'use strict';

const { version } = require('../package.json');

// How many lookups one key makes at once. A Split node can send a thousand messages in the same moment.
const AT_ONCE = 10;

module.exports = (RED) => {
    /** An API key, and the client every lookup node that uses it shares, its answers included. */
    function Service(config) {
        RED.nodes.createNode(this, config);
        const apiKey = (this.credentials?.apiKey ?? '').trim();
        const inTurn = gate(AT_ONCE);
        let client;
        /** Runs one lookup, `look` getting the client. */
        this.look = async (look) => {
            if (apiKey === '') {
                throw new Error('no API key: set one in the node\'s InternetData key');
            }
            client ??= clientOf(apiKey, config.baseUrl);
            const shared = await client;
            return inTurn(() => look(shared));
        };
    }
    RED.nodes.registerType('internetdata-config', Service, { credentials: { apiKey: { type: 'password' } } });

    register('internetdata-ip', async (client, asked) => {
        if (!Array.isArray(asked)) {
            return (await client.lookup(textOf(asked, 'an IP address'))).raw;
        }
        const ips = asked.map((ip) => textOf(ip, 'an IP address'));
        const answers = await client.lookupBatch(ips);
        // One bad address leaves the rest their answers. All of them failing is the node's own failure.
        const failures = ips.map((ip) => answers.get(ip)).filter((answer) => answer instanceof Error);
        if (failures.length > 0 && failures.length === ips.length) {
            throw failures[0];
        }
        return ips.map((ip) => {
            const answer = answers.get(ip);
            return answer instanceof Error ? { ip: ip, error: answer.message } : answer.raw;
        });
    });

    register('internetdata-asn', async (client, asked) => {
        const written = textOf(asked, 'an AS number').replace(/^as/i, '');
        if (!/^\d+$/.test(written)) {
            throw new Error(`"${written}" is not an AS number like AS15169`);
        }
        return (await client.lookupAsn(Number(written))).raw;
    });

    register('internetdata-domain', async (client, asked) =>
        (await client.lookupDomain(textOf(asked, 'a domain'))).raw);

    function register(type, look) {
        RED.nodes.registerType(type, function Lookup(config) {
            RED.nodes.createNode(this, config);
            const service = RED.nodes.getNode(config.service);
            let pending = 0;
            this.on('input', async (msg, send, done) => {
                pending++;
                this.status({ fill: 'blue', shape: 'ring', text: 'looking up' });
                try {
                    if (!service) {
                        throw new Error('no InternetData key: choose or add one in the node');
                    }
                    const asked = await valueOf(this, config, msg);
                    const answer = await service.look((client) => look(client, asked));
                    // A copy, since the client keeps the answer and a later node may change the message.
                    RED.util.setMessageProperty(msg, config.target || 'payload', RED.util.cloneMessage(answer), true);
                    pending--;
                    this.status(pending > 0 ? { fill: 'blue', shape: 'ring', text: 'looking up' } : {});
                    send(msg);
                    done();
                } catch (err) {
                    pending--;
                    this.status({ fill: 'red', shape: 'ring', text: err.message.slice(0, 60) });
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

async function clientOf(apiKey, baseUrl) {
    // The SDK is an ES module, which Node-RED's own loader can't require in every release of Node.js it runs on.
    const { InternetData } = await import('@internetdata/internetdata');
    return new InternetData({
        apiKey: apiKey,
        ...(baseUrl ? { baseUrl: baseUrl } : {}),
        fetch: (input, init) => {
            const request = new Request(input, init);
            const sdk = request.headers.get('user-agent');
            request.headers.set('user-agent', `internetdata-node-red/${version}${sdk === null ? '' : ` ${sdk}`}`);
            return fetch(request);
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

/** Lets `limit` tasks run at once, and the rest wait in line. */
function gate(limit) {
    const waiting = [];
    let running = 0;
    return async (task) => {
        if (running < limit) {
            running++;
        } else {
            await new Promise((resolve) => waiting.push(resolve));
        }
        try {
            return await task();
        } finally {
            const next = waiting.shift();
            if (next === undefined) {
                running--;
            } else {
                next();
            }
        }
    };
}
