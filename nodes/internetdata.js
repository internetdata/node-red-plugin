'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');

const { version } = require('../package.json');

// How many lookups one key makes at once. A Split node can send a thousand messages in the same moment.
const AT_ONCE = 10;
// How many of those can be lists. One can take a minute, and a visitor's lookup would wait behind it.
const LISTS_AT_ONCE = 5;
// A flow can be holding a visitor's page meanwhile, so a lookup gets this long, twice at most. A list takes longer.
const TIMEOUT_MS = 5_000;
const BATCH_TIMEOUT_MS = 30_000;
const REST_AFTER = 3;
const REST_MS = 30_000;
const LONGEST_REST_MS = 60_000;
// Whether a list's request for one address alone failed, which that address's error doesn't say.
const asking = new AsyncLocalStorage();

module.exports = (RED) => {
    /** An API key, and the client every lookup node that uses it shares, its answers included. */
    function Service(config) {
        RED.nodes.createNode(this, config);
        const apiKey = (this.credentials?.apiKey ?? '').trim();
        const inTurn = gate(AT_ONCE);
        const listsInTurn = gate(LISTS_AT_ONCE);
        const api = patience();
        let client;
        /** Runs one lookup of a node's, `look` getting the client and what it is asked through. */
        this.look = async (node, isList, look) => {
            if (apiKey === '') {
                throw new Error('no API key: set one in the node\'s InternetData key');
            }
            client ??= clientOf(apiKey, config.baseUrl, api.fetch);
            const shared = await client;
            const run = () => inTurn(() => look(shared, api.ask), node);
            return isList ? listsInTurn(run, node) : run();
        };
        /** Takes a node's own lookups out of the line. */
        this.leave = (node, err) => [listsInTurn, inTurn].forEach((line) => line.leave(node, err));
        // A redeploy stops the lookups still in line, which would spend the quota for no one.
        this.on('close', () => {
            const err = new Error('the flow was stopped before this lookup');
            [listsInTurn, inTurn].forEach((line) => line.stop(err));
        });
    }
    RED.nodes.registerType('internetdata-config', Service, { credentials: { apiKey: { type: 'password' } } });

    register('internetdata-ip', async (client, asked, ask) => {
        if (!Array.isArray(asked)) {
            const ip = textOf(asked, 'an IP address');
            return (await ask(ip, () => client.lookup(ip), TIMEOUT_MS + 1000)).raw;
        }
        const ips = asked.map((ip) => {
            try {
                return textOf(ip, 'an IP address');
            } catch (err) {
                return err;
            }
        });
        const known = ips.filter((ip) => !(ip instanceof Error));
        const answers = new Map();
        let failed;
        try {
            await ask(known.join(), async () => {
                // Asked once more, it asks only for the addresses that got no answer, since each one asked for is paid for.
                const left = known.filter((ip) => !answers.has(ip) || answers.get(ip) instanceof Error);
                const request = { failedAlone: false };
                const given = await asking.run(request, () => client.lookupBatch(left, { timeoutMs: BATCH_TIMEOUT_MS, retries: 0 }));
                given.forEach((answer, ip) => answers.set(ip, answer));
                const err = failedRequest(given, request.failedAlone);
                if (err !== undefined) {
                    throw err;
                }
            }, null);
        } catch (err) {
            if (answers.size === 0) {
                throw err;
            }
            failed = err;
        }
        const found = ips.map((ip) => (ip instanceof Error ? ip : answers.get(ip)));
        // One bad address leaves the rest their answers. All of them failing is the node's own failure, and so is a request
        // that failed, though the SDK answers a private address without one.
        const errors = found.filter((answer) => answer instanceof Error);
        const unasked = found.filter((answer) => answer.isBogon).length;
        if (errors.length > 0 && errors.length + (failed ? unasked : 0) === found.length) {
            throw failed ?? errors[0];
        }
        return found.map((answer, i) =>
            (answer instanceof Error ? { ip: asked[i], error: answer.message } : answer.raw));
    });

    register('internetdata-asn', async (client, asked, ask) => {
        const written = textOf(asked, 'an AS number').replace(/^as/i, '');
        if (!/^\d+$/.test(written)) {
            throw new Error(`"${written}" is not an AS number like AS15169`);
        }
        return (await ask(`AS${written}`, () => client.lookupAsn(Number(written)), TIMEOUT_MS + 1000)).raw;
    });

    register('internetdata-domain', async (client, asked, ask) => {
        const domain = textOf(asked, 'a domain');
        return (await ask(domain, () => client.lookupDomain(domain), TIMEOUT_MS + 1000)).raw;
    });

    function register(type, look) {
        RED.nodes.registerType(type, function Lookup(config) {
            RED.nodes.createNode(this, config);
            const service = RED.nodes.getNode(config.service);
            let pending = 0;
            let closed = false;
            this.on('close', () => {
                closed = true;
                service?.leave(this, new Error('the flow was stopped before this lookup'));
            });
            // After a redeploy the status is the new node's.
            const say = (status) => closed || this.status(status);
            this.on('input', async (msg, send, done) => {
                pending++;
                say({ fill: 'blue', shape: 'ring', text: 'looking up' });
                try {
                    if (!service) {
                        throw new Error('no InternetData key: choose or add one in the node');
                    }
                    const asked = await valueOf(this, config, msg);
                    const answer = await service.look(this, Array.isArray(asked) && asked.length > 0, (client, ask) => look(client, asked, ask));
                    // A copy, since the client keeps the answer and a later node may change the message.
                    const target = config.target || 'payload';
                    if (RED.util.setMessageProperty(msg, target, RED.util.cloneMessage(answer), true) === false) {
                        throw new Error(`msg.${target} can't take the answer: something on the way to it is no object`);
                    }
                    pending--;
                    say(pending > 0 ? { fill: 'blue', shape: 'ring', text: 'looking up' } : {});
                    send(msg);
                    done();
                } catch (err) {
                    pending--;
                    say({ fill: 'red', shape: 'ring', text: err.message.slice(0, 60) });
                    done(err);
                }
            });
        });
    }

    function valueOf(node, config, msg) {
        return new Promise((resolve, reject) => {
            RED.util.evaluateNodeProperty(config.property || 'payload', config.propertyType || 'msg', node, msg,
                (err, value) => (err ? reject(err) : resolve(value)));
        });
    }
};

async function clientOf(apiKey, baseUrl, send) {
    // The SDK is an ES module, which Node-RED's own loader can't require in every release of Node.js it runs on.
    const { InternetData } = await import('@internetdata/internetdata');
    return new InternetData({
        apiKey: apiKey,
        ...(baseUrl ? { baseUrl: baseUrl } : {}),
        timeoutMs: TIMEOUT_MS,
        retries: 0,
        fetch: (input, init) => {
            const request = new Request(input, init);
            const sdk = request.headers.get('user-agent');
            request.headers.set('user-agent', `internetdata-node-red/${version}${sdk === null ? '' : ` ${sdk}`}`);
            return send(request);
        },
    });
}

function textOf(value, what) {
    const text = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    if (text === '') {
        throw new Error(`the message holds no ${what.replace(/^an? /, '')} where the node looks for one`);
    }
    return text;
}

/** Lets `limit` tasks run at once, and the rest wait in line, until the node that sent them, or the key's own, closes. */
function gate(limit) {
    const waiting = [];
    let running = 0;
    let over = null;
    const inTurn = async (task, owner) => {
        if (over !== null) {
            throw over;
        }
        if (running < limit) {
            running++;
        } else {
            await new Promise((resolve, reject) => waiting.push({ owner: owner, go: resolve, leave: reject }));
        }
        try {
            return await task();
        } finally {
            const next = waiting.shift();
            if (next === undefined) {
                running--;
            } else {
                next.go();
            }
        }
    };
    inTurn.leave = (owner, err) => {
        const left = waiting.filter((one) => one.owner === owner);
        const others = waiting.filter((one) => one.owner !== owner);
        waiting.splice(0, waiting.length, ...others);
        left.forEach((one) => one.leave(err));
    };
    inTurn.stop = (err) => {
        over = err;
        waiting.splice(0).forEach((one) => one.leave(err));
    };
    return inTurn;
}

/**
 * Asks once more where that may help, and then gives up: the SDK would wait as long as a `Retry-After` says. After three
 * lookups in a row without an answer, or one told to wait, it sends none for a while, so that nobody waits out an outage.
 */
function patience() {
    const unanswered = new Set();
    let until = 0;
    let why;
    const rest = (ms, err) => {
        until = Math.max(until, performance.now() + ms);
        why = err;
        unanswered.clear();
    };
    const resting = () => performance.now() < until;
    return {
        fetch: async (request) => {
            const list = asking.getStore();
            const isAlone = list !== undefined && (await request.clone().json()).ips.length === 1;
            if (isAlone) {
                list.failedAlone = true;
            }
            if (resting()) {
                throw why;
            }
            const res = await fetch(request);
            // An API that stalls halfway hasn't answered, nor has the page of a proxy in front of it, so all of it is read first.
            const text = await res.clone().text();
            if (res.status < 500 && res.status !== 429 && isJson(text)) {
                if (isAlone) {
                    list.failedAlone = false;
                }
                unanswered.clear();
            }
            return res;
        },
        ask: async (what, look, limitMs) => {
            for (let tries = 1; ; tries++) {
                try {
                    return await (limitMs === null ? look() : within(limitMs, look()));
                } catch (err) {
                    if (!err.retryable) {
                        throw err;
                    }
                    const wait = (err.retryAfterSeconds ?? 1) * 1000;
                    if (resting()) {
                        // Asked before the rest began, and told to wait: it may be for longer than the rest.
                        if (err.kind === 'rate_limited' && err !== why) {
                            rest(Math.min(wait, LONGEST_REST_MS), err);
                        }
                        throw why;
                    }
                    if (tries === 1 && wait <= 1000) {
                        await new Promise((resolve) => setTimeout(resolve, wait));
                        continue;
                    }
                    // By what was asked, since one address the API has no answer for is no outage.
                    unanswered.add(what);
                    if (err.kind === 'rate_limited') {
                        rest(Math.min(wait, LONGEST_REST_MS), err);
                    } else if (unanswered.size >= REST_AFTER) {
                        rest(REST_MS, err);
                    }
                    throw err;
                }
            }
        },
    };
}

/**
 * The error of a list's request that failed. The SDK gives it to every address of that request, and an address's own error
 * to that one alone, which is only ever the address's fault or the server's. `failedAlone` tells the two apart for a request
 * of one address, the only one or what is left of a list past a thousand.
 */
function failedRequest(answers, failedAlone) {
    const seen = new Set();
    let last;
    for (const answer of answers.values()) {
        if (!(answer instanceof Error)) {
            continue;
        }
        const isOwn = answer.kind === undefined || answer.kind === 'server_error'
            || (answer.kind === 'bad_request' && answer.status !== 402);
        if (!isOwn || seen.has(answer)) {
            return answer;
        }
        seen.add(answer);
        last = answer.kind === 'server_error' ? answer : last;
    }
    return failedAlone ? last : undefined;
}

function isJson(text) {
    try {
        JSON.parse(text);
        return true;
    } catch {
        return false;
    }
}

/** A lookup of an address that a list is asking for already waits for the list, which may take a minute. */
async function within(ms, answer) {
    let timer;
    const late = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${ms / 1000} seconds`)), ms);
    });
    try {
        return await Promise.race([answer, late]);
    } finally {
        clearTimeout(timer);
    }
}
