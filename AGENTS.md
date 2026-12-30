# Instructions for agents

Static WebGL 2 page, served from `public/` by Cloudflare Workers static assets. No build step and no Worker code. How it works: `README.md`.

## Get it running

Needs Git, Node.js 22.19 or newer and npm. Blender, uv and Python are not needed for this.

```bash
git clone https://github.com/realpxl/tower-view.git
cd tower-view
npm ci
npm test
npm run dev      # http://localhost:8790, keeps running
```

In an existing clone: `git pull --ff-only`, then `npm ci` and `npm test`. If the pull fails, tell the user. Do not reset or force anything.

`http://localhost:8790/pictures/manifest.json` must answer 200. For a look at the page, `?sun=42` shows day, `?sun=-4` dusk and `?sun=-14` night. It needs a browser with WebGL 2.

## Deploy

`npm run deploy` goes live at once and does not ask. It also takes over the addresses in `wrangler.jsonc`, even if another project uses them. So get a yes from the user first, naming the address.

1. **Whose site is it?** `wrangler.jsonc` names `sky.pxl.ch` and `tower.pxl.ch`, which belong to the owner of this repo. For anyone else, replace the file first:

   ```jsonc
   {
     "name": "my-tower-view",
     "compatibility_date": "2026-12-28",
     "assets": { "directory": "./public" },
     "workers_dev": true
   }
   ```

   This publishes to `my-tower-view.<account>.workers.dev`. For an own domain on Cloudflare, add `"routes": [{ "pattern": "view.example.com", "custom_domain": true }]`.
2. **Signed in?** Check with `npx wrangler whoami`. If not, ask the user to sign in or to set `CLOUDFLARE_API_TOKEN`. Never ask for the token in the chat and never write it into a file here.
3. **Check:** `npm ci`, `npm test`, then `npx wrangler deploy --dry-run`.
4. **Deploy:** `npm run deploy`.
5. **Verify:** `/`, `/tower.js` and `/pictures/manifest.json` answer 200, and `/tower.js` is the same as `public/tower.js`. For a minute or two after a deploy, old and new files can be mixed: wait before you look for a mistake.

To undo a deploy: `npx wrangler rollback`, after asking the user.

Any other host for static files works too: publish `public/` as the root of a domain, because all paths start with `/`. Carry over the headers in `public/_headers`.

## Real flights

The public site shows simulated flights only. Real ones need `python3 local/server.py` on the user's own computer or home server, so that the requests come from their own internet connection. It answers on `http://127.0.0.1:8080`, on that machine only.

- Installing `local/` on the user's own computer or home server is fine. Never put it, or data from adsb.fi, on a public site: its terms allow personal use only.
- Do not move the requests into the page or a Worker: neither service allows requests from a browser, adsb.fi blocks Cloudflare, and adsb.lol's daily limit is used up there.
- Do not lower the waiting times in `server.py`. Refused requests count towards the limit.

## When you change something

- Run `npm test` before every commit.
- Files in dated folders under `public/pictures/` are cached for a year: never change one in place, add a new folder.
- `TOWER`, `PICTURE_LIGHT` and `DAY_LIGHT` in `public/tower.js` repeat values of `tower/scene.toml`: change both.
- `local/live.js` uses names from `public/tower.js`, and no test covers it. After renaming something there, start `local/server.py` and look at the page.
- Keep the credits on the page and the licence files. The code is GPL 2 only, other parts have their own terms, see the end of `README.md`.
- No frameworks, no build step. wrangler is the only dependency.
