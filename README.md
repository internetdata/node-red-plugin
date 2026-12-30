# [<img src="https://s3.internetdata.io/internetdata-public/brand/mark.svg" alt="InternetData" height="28"/>](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin) InternetData Node-RED Nodes

[![npm](https://img.shields.io/npm/v/@internetdata/node-red-internetdata)](https://www.npmjs.com/package/@internetdata/node-red-internetdata)
[![license](https://img.shields.io/github/license/internetdata/node-red-plugin)](LICENSE)

The official [InternetData](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin) nodes for [Node-RED](https://nodered.org). They look up an IP address, an AS or a domain in a flow: where an address is, whose network and company it belongs to, and whether it's a VPN, a proxy or a Tor node.

![A flow that looks up each visitor and refuses those on Tor or a VPN](https://raw.githubusercontent.com/internetdata/node-red-plugin/main/assets/flow.png)

## Getting Started

1. In Node-RED, open the menu, choose **Manage palette** > **Install**, and search for `@internetdata/node-red-internetdata`. Or run this in your Node-RED folder, usually `~/.node-red`, and restart Node-RED:

```bash
npm install @internetdata/node-red-internetdata
```

2. Create a free API key, with no card, in the [InternetData console](https://app.internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin).
3. Drag an **ip lookup** node into a flow, open it, and add the key under **Key**. The other nodes can use the same one.

It takes Node-RED 4 or later on Node.js 22 or later.

## Nodes

| Node | Takes | Answers |
| --- | --- | --- |
| **ip lookup** | An address, or a list of them on a paid plan | The country, the AS, the hostname, Tor and privacy relays on a free key; the city, VPNs, hosting and more on a paid plan, some of which also include the proxies and the company |
| **asn lookup** | An AS number, such as `AS15169` | The AS's name, country, registry and allocation date on a free key; its type and prefixes on a paid plan, some of which also include its peers and upstreams |
| **domain lookup** | A domain | Whether it's registered and which DNS records it has on a free key; the records and the networks behind them on a paid plan |

Each reads `msg.payload` and puts the answer in its place. **Look up** and **Answer in** change where, so a message can keep what it had:

```json
{
  "payload": "185.65.134.1",
  "internetdata": {
    "ip": "185.65.134.1",
    "is_tor": false,
    "location": { "country": "NL", "country_name": "The Netherlands" },
    "asn": { "asn": 39351, "name": "31173 Services AB" }
  }
}
```

The answer is the API's own JSON, and [its reference](https://docs.internetdata.io/api?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin) lists every field. A field your plan leaves out is absent, never `false`. The [pricing page](https://internetdata.io/pricing?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin) says which plan answers what, at the volume you need.

A list is one batch, and its answer a list in the same order, where an address that couldn't be looked up has an `error`. When a lookup fails, no message goes on and a **Catch** node gets the error, so catch it where the flow must carry on.

## Examples

**Import** > **Examples** in Node-RED's menu has three:

- **Look up an address, a network and a domain** runs each node at the press of a button.
- **Refuse visitors on Tor or a VPN** is the flow in the picture. It serves a page to everyone else, and to a visitor whose lookup failed. If nginx, a CDN or another proxy is in front of Node-RED, name it before you rely on this flow: until you do, `msg.req.ip` is the proxy's address and not the visitor's. Set `httpServerOptions: { 'trust proxy': 'loopback, uniquelocal' }` in `settings.js`, which trusts a proxy on the same machine or your own network, or [name the addresses](https://docs.internetdata.io/get-started/visitor-address?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin) of one elsewhere. A proxy on your own network is easy to notice, since the flow refuses private addresses and so refuses everybody. A CDN isn't: its address is a public one that looks clean, so everybody gets the page, Tor included.
- **Look up a list of addresses** sends one batch, on a paid plan.

## Costs and failures

Each lookup counts against your organization's quota. The nodes that share a key keep an address's answer for an hour, so asking again within it costs nothing, and make at most ten lookups at once, five of them lists. A lookup that gets no answer in five seconds is tried once more, and then fails. After three different lookups in a row that got no answer, nothing is asked for half a minute, so an outage doesn't hold everybody up. If the API says to wait, nothing is asked until then, for a minute at most.

Node-RED keeps the key among your flow's credentials, out of what you export. To keep it out of that file too, set it to `${INTERNETDATA_API_KEY}` and give Node-RED that environment variable.

## What it sends

What you look up, with your API key, to `https://api.internetdata.io`. Nothing else in a message leaves Node-RED.

## Development

`bash scripts/e2e.sh` packs the nodes, installs them in two releases of Node-RED in Docker, and runs the examples against a stand-in for the API.

## Other Libraries

There are official InternetData client libraries available for many languages including PHP, Python, Go, Java, and Ruby. See our GitHub at https://github.com/internetdata for more.

## About InternetData

Geolocation, anonymity, ownership, network, service and domain data for any IP address, AS or domain, by API or as databases you download.

[<picture><source media="(prefers-color-scheme: dark)" srcset="https://s3.internetdata.io/internetdata-public/brand/logo-dark.svg"><img src="https://s3.internetdata.io/internetdata-public/brand/logo.svg" alt="InternetData" height="40"/></picture>](https://internetdata.io/?utm_source=readme&utm_medium=referral&utm_campaign=node-red-plugin)

## License

This project is licensed under the [MIT License](LICENSE).
