# Changelog

What each release changed for you, newest first. Each line is a commit's summary, linked to its full description and diff.

## 1.0.2 - 2026-12-27

### Fixes

- Keep nobody waiting: fail a lookup in seconds, and rest while the API is down ([`d2d327b`](https://github.com/internetdata/node-red-plugin/commit/d2d327b7e81db2023ea01cdc9ef5ff0ffb7f52dc))
- Refuse a private address in the example that refuses Tor and VPN visitors ([`fffc7bd`](https://github.com/internetdata/node-red-plugin/commit/fffc7bd0c2366959196002804b0c26f5a1f887cf))

## 1.0.1 - 2026-12-24

### Fixes

- Refuse text that only looks like an address, such as `010.0.0.1`, which programs read as two different ones ([`373d23d`](https://github.com/internetdata/node-red-plugin/commit/373d23ddf0f6829543373b8c643657963d9329bc))

## 1.0.0 - 2026-12-23

### Features

- Look up IP addresses, ASNs and domains in Node-RED flows ([`f34bbdf`](https://github.com/internetdata/node-red-plugin/commit/f34bbdfa01abe91a49413b66d46daefc7ca5ef6f))
