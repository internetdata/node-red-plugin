# Changelog

What each release changed for you, newest first. Each line is a commit's summary, linked to its full description and diff.

## 1.0.4 - 2026-12-30

### Fixes

- Ask for five lists at once at most. A list can take a minute, and ten of them kept a visitor's lookup waiting behind them ([`0a69153`](https://github.com/internetdata/node-red-plugin/commit/0a69153fa958b1485be75fe374445cf2c0011407))
- Try a list again, and rest after three, when it needs one address alone and the API is down. The failure was taken for that address's own ([`0a69153`](https://github.com/internetdata/node-red-plugin/commit/0a69153fa958b1485be75fe374445cf2c0011407), [`3b1ea23`](https://github.com/internetdata/node-red-plugin/commit/3b1ea23889ac4090ba83eb4ef79ac94958e9aa25))
- Fail a list that asks for one address beside a private one while the nodes rest, where it went on with an error inside it ([`3b1ea23`](https://github.com/internetdata/node-red-plugin/commit/3b1ea23889ac4090ba83eb4ef79ac94958e9aa25))
- Say in the README that three different lookups without an answer make the nodes rest ([`0a69153`](https://github.com/internetdata/node-red-plugin/commit/0a69153fa958b1485be75fe374445cf2c0011407))
- Take the InternetData library's 3.11.0 ([`0a69153`](https://github.com/internetdata/node-red-plugin/commit/0a69153fa958b1485be75fe374445cf2c0011407))

## 1.0.3 - 2026-12-27

### Fixes

- Fail a list at once when the API says to wait, where it hung for as long as it was told, and rest after three lists that got no answer ([`b8658fd`](https://github.com/internetdata/node-red-plugin/commit/b8658fd048ec6ca9a5f0b165d9d1434e1f13a293))
- Rest for as long as the API last said, where a longer wait was dropped if the nodes were resting already ([`366bcfc`](https://github.com/internetdata/node-red-plugin/commit/366bcfc4fc9f3b62e9a56e9c734d0a650641da7b))
- Keep a list's other answers when one address has an error of its own beside a private one ([`b8658fd`](https://github.com/internetdata/node-red-plugin/commit/b8658fd048ec6ca9a5f0b165d9d1434e1f13a293))
- Rest while a proxy's maintenance page answers for the API ([`b8658fd`](https://github.com/internetdata/node-red-plugin/commit/b8658fd048ec6ca9a5f0b165d9d1434e1f13a293))
- README and the example: name a proxy in front of Node-RED before you rely on the flow. Behind a CDN it wasn't told about, the example lets everybody in, Tor included ([`b8efa44`](https://github.com/internetdata/node-red-plugin/commit/b8efa4425923c982c24a6b5397bac3b4ac7985f0))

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
