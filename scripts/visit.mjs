// Asks a running Node-RED for lookups over HTTP, and its editor for what a user sees of the package.
import assert from 'node:assert/strict';

const base = `http://${process.argv[2]}:1880`;
const api = async () => (await fetch(`http://api-${process.argv[2]}:9001/calls`)).json();

for (let i = 0; ; i++) {
    const nodes = await fetch(`${base}/nodes`, { headers: { accept: 'application/json' } }).then((res) => res.json()).catch(() => []);
    const ours = nodes.find((node) => node.module === '@internetdata/node-red-internetdata');
    // The flows start a moment after the editor answers.
    if (ours !== undefined && (await fetch(`${base}/ip`, { method: 'POST' })).status !== 404) {
        assert.deepEqual([ours.enabled, ours.err, ours.types.sort()], [true, undefined, ['internetdata-asn', 'internetdata-config', 'internetdata-domain', 'internetdata-ip']]);
        break;
    }
    assert.ok(i < 120, 'Node-RED never loaded the package');
    await new Promise((resolve) => setTimeout(resolve, 500));
}
const ask = async (route, value) => {
    const res = await fetch(`${base}/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ask: value }) });
    return { status: res.status, body: await res.json().catch(() => undefined) };
};
const failure = async (route, value) => {
    const { status, body } = await ask(route, value);
    assert.equal(status, 500, JSON.stringify(body));
    return body.error;
};

const google = (await ask('ip', '8.8.8.8')).body;
assert.deepEqual([google.ip, google.location.country, google.asn.name, google.is_tor, 'is_vpn' in google], ['8.8.8.8', 'US', 'Google LLC', false, false]);
assert.deepEqual((await ask('beside', '8.8.8.8')).body, { ask: '8.8.8.8', internetdata: google });
assert.deepEqual((await ask('fixed', 'anything')).body, google);
assert.deepEqual((await ask('jsonata', ' 8.8.8.8 , 10.0.0.1')).body, google);
assert.deepEqual((await ask('ip-env', '8.8.8.8')).body, google);
assert.equal((await ask('ip', '192.168.1.1')).body.is_bogon, true);
for (const asn of ['AS15169', ' as15169', 15169]) {
    assert.equal((await ask('asn', asn)).body.name, 'Google LLC');
}
assert.equal((await ask('domain', 'example.com')).body.domain, 'example.com');
const list = (await ask('ip-paid', ['8.8.8.8', '45.33.32.9', '171.25.193.25', '8.8.8.8'])).body;
assert.deepEqual(list.map((one) => [one.ip, one.error ?? one.is_tor]), [['8.8.8.8', false], ['45.33.32.9', 'no answer for this one'], ['171.25.193.25', true], ['8.8.8.8', false]]);

assert.deepEqual((await ask('ip-paid', [])).body, []);
const gaps = (await ask('ip-paid', ['8.8.8.8', '', null, '171.25.193.25'])).body;
assert.deepEqual(gaps.map((one) => [one.ip, /holds no IP address/.test(one.error)]), [['8.8.8.8', false], ['', true], [null, true], ['171.25.193.25', false]]);
assert.match(await failure('beneath', '8.8.8.8'), /msg\.payload\.ask\.internetdata can't take the answer/);
assert.match(await failure('ip', ['45.33.32.2', '45.33.32.3']), /paid plan/);
assert.match(await failure('ip', ['192.168.1.1', '45.33.32.2', '45.33.32.3']), /paid plan/, 'a private address is no answer of the API');
const typo = (await ask('ip-paid', ['192.168.1.1', 'nonsense'])).body;
assert.deepEqual(typo.map((one) => [one.ip, one.error ?? one.is_bogon]), [['192.168.1.1', true], ['nonsense', 'no answer for this one']]);
assert.match(await failure('ip', 'nonsense'), /not an IP address/);
assert.match(await failure('ip', undefined), /holds no IP address/);
assert.match(await failure('ip-wrong', '8.8.8.8'), /key/);
assert.match(await failure('ip-empty', '8.8.8.8'), /no API key/);
assert.match(await failure('ip-none', '8.8.8.8'), /no InternetData key/);
assert.match(await failure('asn', 'google'), /not an AS number/);
assert.match(await failure('asn', 'AS64496'), /nothing for .*64496/);
assert.match(await failure('domain', 'none.example'), /nothing for .*none\.example/);

// The example a site can run: Tor and VPN visitors refused, with a private address, which is a proxy's and says nothing of
// the visitor, and everyone else greeted, a failed lookup's included.
const visit = (ip) => fetch(`${base}/hello`, { headers: { 'x-forwarded-for': ip } }).then(async (res) => [res.status, await res.text()]);
assert.deepEqual(await visit('8.8.8.8'), [200, 'Hello from United States!']);
assert.equal((await visit('171.25.193.25'))[0], 403);
assert.equal((await visit('45.33.32.1'))[0], 403);
const [refused, why] = await visit('192.168.1.9');
assert.deepEqual([refused, /set trust proxy/.test(why)], [403, true], why);
assert.deepEqual(await visit('45.33.32.9'), [200, 'Hello!']);

// A flood of messages is a few lookups at a time, and one address one lookup.
const before = (await api()).calls.length;
await Promise.all(Array.from({ length: 80 }, (_, i) => ask('ip', `45.40.1.${(i % 40) + 1}`)));
const { calls, most } = await api();
assert.ok(calls.length - before === 40 && most <= 10, `${calls.length - before} lookups, ${most} at once`);
assert.ok(calls.every((call) => /^internetdata-node-red\/\d+\.\d+\.\d+ internetdata-nodejs\/\d/.test(call.agent)), calls[0].agent);

// Beside the rest, since it takes 22 seconds: an API that stalls halfway through each answer hasn't answered, though the start
// of one always comes after the last failure.
const stalled = Promise.all([1, 2, 3].map(async (i) => {
    await new Promise((resolve) => setTimeout(resolve, (i - 1) * 5500));
    return ask('ip-stalled', `45.43.0.${i}`);
}));

// Beside the rest as well: a page of a proxy's that says the API is down is no answer of its own.
const isAsked = async (text) => (await api()).calls.some((call) => call.path.includes(text) || call.body.includes(text));
const down = (async () => {
    for (const i of [1, 2, 3]) {
        await failure('ip-html', `45.45.0.${i}`);
    }
    await failure('ip-html', '45.45.0.4');
    assert.ok(!await isAsked('45.45.0.4'), 'nothing is asked past the page that says the API is down');
})();

// A list told to come back in a minute isn't held for it either, and neither it nor the next asks until then.
const listed = performance.now();
assert.match(await failure('list-wait', ['45.44.0.1', '45.40.9.1']), /too many lists/);
assert.match(await failure('list-wait', ['45.40.9.2', '45.40.9.3']), /too many lists/);
assert.ok(performance.now() - listed < 1000, `held for ${Math.round(performance.now() - listed)} ms`);
assert.ok(!await isAsked('45.40.9.2'), 'no list is asked for of an API that said to wait');
// Three lists without an answer are an outage, too.
for (const i of [1, 2, 3]) {
    assert.match(await failure('list-out', [`45.44.1.${i}`, `45.40.8.${i}`]), /out of order/);
}
assert.match(await failure('list-out', ['45.40.9.4', '45.40.9.5']), /out of order/);
assert.ok(!await isAsked('45.40.9.4'), 'no list is asked for of an API that is out of order');
// An address's own error takes no other's answer along, a private one's included.
const own = (await ask('ip-paid', ['192.168.1.1', '45.33.32.9'])).body;
assert.deepEqual(own.map((one) => [one.ip, one.error ?? one.is_bogon]), [['192.168.1.1', true], ['45.33.32.9', 'no answer for this one']]);

// A list of one address is asked for once more when its request fails, and three of them are an outage as well. One the API
// answers, with an error of the address's own, isn't.
const times = async (text) => (await api()).calls.filter((call) => call.body.includes(text)).length;
for (const i of [1, 2, 3]) {
    assert.match(await failure('list-one', ['45.40.7.' + i]), /no answer for this one/);
}
assert.equal(await times('45.40.7.1"'), 1, 'an answered list is asked for once');
for (const i of [6, 7, 8]) {
    assert.match(await failure('list-one', [`45.44.1.${i}`]), /out of order/);
}
assert.equal(await times('45.44.1.6"'), 2, 'a list of one address gets its second try');
assert.match(await failure('list-one', ['45.40.9.6']), /out of order/);
assert.ok(!await isAsked('45.40.9.6'), 'three lists of one address start the rest');
assert.match(await failure('list-one', ['192.168.1.1', '45.40.9.7']), /out of order/, 'nor does a private address hide the rest');
// What is left of a list past a thousand is a request of its own.
await ask('list-long', [...Array.from({ length: 1000 }, (_, i) => `45.47.${i >> 8}.${i & 255}`), '45.44.1.9']);
assert.equal(await times('45.44.1.9"'), 2, 'a list\'s last address gets its second try');

// Lists that take long leave a visitor's lookup a place.
const slow = Array.from({ length: 12 }, (_, i) => ask('list-slow', [`45.46.0.${i}`, `45.46.1.${i}`]));
await new Promise((resolve) => setTimeout(resolve, 200));
const quick = performance.now();
assert.equal((await ask('list-slow', '45.40.6.1')).status, 200);
assert.deepEqual((await ask('list-slow', [])).body, []);
assert.ok(performance.now() - quick < 1500, `held for ${Math.round(performance.now() - quick)} ms behind the lists`);
// The stand-in counts a list once it has answered it, after three seconds.
await new Promise((resolve) => setTimeout(resolve, 3500 - (performance.now() - quick)));
assert.equal(await times('45.46.0.'), 5, 'five lists at once');
await Promise.all(slow);
assert.equal(await times('45.46.0.'), 12, 'and the rest after them');

// An API that hangs holds a visitor for two short tries.
const begun = performance.now();
assert.deepEqual(await visit('45.33.32.99'), [200, 'Hello!']);
assert.ok(performance.now() - begun < 13_000, `held for ${Math.round(performance.now() - begun)} ms`);

// Told to come back in a minute, nobody is held for it, and nothing is asked until then. What is known is still answered.
const told = performance.now();
assert.deepEqual(await visit('45.33.32.98'), [200, 'Hello!']);
assert.deepEqual(await visit('45.40.2.1'), [200, 'Hello!']);
assert.equal((await visit('171.25.193.25'))[0], 403);
assert.ok(performance.now() - told < 2000, `held for ${Math.round(performance.now() - told)} ms`);
assert.ok(!(await api()).calls.some((call) => call.path === '/45.40.2.1'), 'nothing is asked of an API that said to wait');

// A node taken out of a flow takes its lookups in line with it, though the key's own node goes on.
const flows = await (await fetch(`${base}/flows`)).json();
const queued = (await api()).calls.length;
const mistake = Array.from({ length: 300 }, (_, i) => ask('ip', `45.41.${(i >> 8) + 4}.${i & 255}`).catch(() => undefined));
await new Promise((resolve) => setTimeout(resolve, 150));
const deploy = (type, body) => fetch(`${base}/flows`, { method: 'POST', headers: { 'node-red-deployment-type': type, 'content-type': 'application/json' }, body: JSON.stringify(body) });
assert.equal((await deploy('nodes', flows.filter((node) => node.id !== 'ip-look'))).status, 204);
await Promise.race([Promise.all(mistake), new Promise((resolve) => setTimeout(resolve, 3000))]);
const wasted = (await api()).calls.length - queued;
assert.ok(wasted > 0 && wasted < 50, `${wasted} of 300 lookups went out for a node that is gone`);
assert.equal((await ask('ip-env', '8.8.8.8')).status, 200, 'the others go on');
assert.equal((await deploy('nodes', flows)).status, 204);

// Three lookups in a row without an answer, and the next fail at once. One address that has none is no outage. The key is one
// that no later check needs, since it goes on resting.
for (const i of [1, 1, 1]) {
    await failure('ip-env', `45.42.0.${i}`);
}
assert.equal((await ask('ip-env', '45.40.3.1')).status, 200);
for (const i of [1, 2, 3]) {
    await failure('ip-env', `45.42.0.${i}`);
}
const resting = performance.now();
assert.match(await failure('ip-env', '45.42.0.4'), /out of order/);
assert.ok(!(await api()).calls.some((call) => call.path === '/45.42.0.4'), 'nothing is asked of an API that is out of order');
assert.equal((await ask('ip-env', '8.8.8.8')).status, 200);
assert.ok(performance.now() - resting < 500, `failed after ${Math.round(performance.now() - resting)} ms`);

await down;
assert.deepEqual((await stalled).map((one) => one.status), [500, 500, 500]);
await failure('ip-stalled', '8.8.8.8');

// A redeploy sends away the lookups still in line, which take nine seconds in all.
const already = (await api()).calls.length;
const flood = Array.from({ length: 300 }, (_, i) => ask('ip', `45.41.${i >> 8}.${i & 255}`).catch(() => undefined));
await new Promise((resolve) => setTimeout(resolve, 150));
const reload = await fetch(`${base}/flows`, { method: 'POST', headers: { 'node-red-deployment-type': 'reload', 'content-type': 'application/json' }, body: '[]' });
assert.equal(reload.status, 204);
await Promise.race([Promise.all(flood), new Promise((resolve) => setTimeout(resolve, 3000))]);
const spent = (await api()).calls.length - already;
assert.ok(spent > 0 && spent < 200, `${spent} of 300 lookups went out after all`);

const html = await (await fetch(`${base}/nodes`, { headers: { accept: 'text/html' } })).text();
assert.ok(html.includes('data-help-name="internetdata-ip"'));
assert.equal((await fetch(`${base}/icons/@internetdata/node-red-internetdata/internetdata.svg`)).headers.get('content-type'), 'image/svg+xml');
// Import > Examples lists each one, by its file's name.
const examples = await (await fetch(`${base}/library/examples/flows/@internetdata/node-red-internetdata/`)).json();
assert.deepEqual(examples.map((example) => example.fn).sort(), process.argv.slice(3).sort());
console.log(`${calls.length} lookups, at most ${most} at once`);
// The requests a redeploy left unanswered would hold this open.
process.exit(0);
