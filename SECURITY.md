# Security Policy

## Supported Versions

There are no numbered releases. Only the current state is supported:

| Version | Supported |
| ------- | --------- |
| `main` branch | :white_check_mark: |
| [sky.pxl.ch](https://sky.pxl.ch) and `tower.pxl.ch` | :white_check_mark: |
| Older commits, forks and other copies | :x: |

## Reporting a Vulnerability

Write to **security@pxl.ch**. Please do not open a public issue for it.

Helpful to include:

- what the problem is and what someone could do with it
- the steps to reproduce it, with the browser or Python version
- the file or address concerned

This is a hobby project run by one person. You can expect a first answer within a week.

- **Accepted:** it gets fixed on `main` and on the live site, and you hear when that is done. Please keep it to yourself until then. If you like, you are named in the commit.
- **Declined:** you get a short explanation why.

There is no bug bounty.

## Scope

In scope are the page (`public/`), the example backend (`local/`), the scripts in `tower/` and `models/`, and the Cloudflare configuration.

Good to know:

- The public site is static. It has no accounts, no forms and no code running on a server.
- `local/server.py` is an example for your own computer and only listens on `127.0.0.1`. Making it reachable from the internet is not supported.
- Problems in Cloudflare, adsb.fi, adsb.lol or Blender belong to those projects.

Please do not run load tests or automated scans against the live site.
