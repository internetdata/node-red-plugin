// Writes the flows and keys the test's Node-RED starts with: the examples, each with the key a user would add, and a few
// that turn an HTTP request into a lookup and its answer into the response.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [examples, data, api] = process.argv.slice(2);
const flows = [];
const keys = {};
const key = (id, apiKey) => {
    flows.push({ id: id, type: 'internetdata-config', name: `the ${id} key`, baseUrl: api });
    keys[id] = { apiKey: apiKey };
};
readdirSync(examples).forEach((file, i) => {
    // Two examples in one runtime need IDs of their own.
    const text = readFileSync(join(examples, file), 'utf8');
    const ids = JSON.parse(text).map((node) => node.id);
    const own = JSON.parse(text, (name, value) => (ids.includes(value) && !['name', 'type'].includes(name) ? `${value}-${i}` : value));
    flows.push(...own.filter((node) => node.type !== 'internetdata-config'));
    key(`internetdata-key-${i}`, 'paid');
});
key('free', 'free');
key('paid', 'paid');
key('wrong', 'no-such-key');
key('from-env', '${TEST_KEY}');
key('stalled', 'free');
key('empty', '');
key('html', 'free');
key('list-wait', 'paid');
key('list-out', 'paid');
key('list-one', 'paid');
key('list-long', 'paid');
key('list-slow', 'paid');

flows.push({ id: 'tests', type: 'tab', label: 'Tests' });
const route = (name, kind, service, more = {}) => {
    const node = (id, type, fields, wires) => flows.push({ id: `${name}-${id}`, z: 'tests', type: type, x: 100, y: 100, ...fields, wires: [wires.map((w) => `${name}-${w}`)] });
    node('in', 'http in', { url: `/${name}`, method: 'post' }, ['look']);
    node('look', `internetdata-${kind}`, { service: service, property: 'payload.ask', propertyType: 'msg', target: 'payload', ...more }, ['out']);
    node('failed', 'catch', { scope: [`${name}-look`] }, ['why']);
    node('why', 'change', { rules: [
        { t: 'set', p: 'payload', pt: 'msg', to: '{ "error": error.message }', tot: 'jsonata' }, { t: 'set', p: 'statusCode', pt: 'msg', to: '500', tot: 'num' },
    ] }, ['out']);
    node('out', 'http response', {}, []);
};
route('ip', 'ip', 'free');
route('ip-paid', 'ip', 'paid');
route('ip-wrong', 'ip', 'wrong');
route('ip-empty', 'ip', 'empty');
route('ip-none', 'ip', 'gone');
route('ip-env', 'ip', 'from-env');
route('ip-stalled', 'ip', 'stalled');
route('ip-html', 'ip', 'html');
route('list-wait', 'ip', 'list-wait');
route('list-out', 'ip', 'list-out');
route('list-one', 'ip', 'list-one');
route('list-long', 'ip', 'list-long');
route('list-slow', 'ip', 'list-slow');
route('asn', 'asn', 'free');
route('domain', 'domain', 'free');
route('beside', 'ip', 'free', { target: 'payload.internetdata' });
route('beneath', 'ip', 'free', { target: 'payload.ask.internetdata' });
route('fixed', 'ip', 'free', { property: '8.8.8.8', propertyType: 'str' });
route('jsonata', 'ip', 'free', { property: '$trim($split(payload.ask, ",")[0])', propertyType: 'jsonata' });
writeFileSync(join(data, 'flows.json'), JSON.stringify(flows, null, 4));
writeFileSync(join(data, 'flows_cred.json'), JSON.stringify(keys));
