# Tower view

The view from the Loorenkopf tower near Zurich, by day, at dusk and at night, with simulated aircraft on their way to and from the airport. No real flight data is used. Live at `sky.pxl.ch`, and at `tower.pxl.ch`, the first name.

A static page: `public/` is served as it is by Cloudflare Workers static assets, without any Worker code.

```bash
npm ci                           # once: installs the locked wrangler version
npx wrangler dev --port 8790     # try it on http://localhost:8790 (?sun=-14 shows night, ?sun=-4 dusk, ?sun=42 day)
node --test test/                # spacing of the aircraft, landings, missing files
npx wrangler deploy              # goes live
```

| Path | Content |
|---|---|
| `public/index.html`, `public/tower.js` | The page |
| `useFlights()` in `tower.js` | Lets a script loaded after it replace the simulated flights with its own |
| `public/pictures/` | Rendered landscape: `manifest.json` names the dated folder in use |
| `public/models/` | Aircraft models, converted |
| `public/settings/` | Flash timings and lamp positions of each type |
| `public/fonts/` | Archivo, latin letters only, SIL Open Font License |
| `public/_headers` | Security policy and caching |
| `tower/` | Scripts that render the landscape, see below. `scene.toml` holds the viewpoint, light and sizes |
| `models/` | Source files of the aircraft models and the scripts that convert them (Blender 5.3) |

**To do before announcing the site:** remove `X-Robots-Tag` from `public/_headers`, and make this repo public. The page links here for the GPL sources of the models, and until then the link leads nowhere.

## Render the landscape

Needs a Mac with Blender 5.3 in `/Applications` and [uv](https://docs.astral.sh/uv/). The first run downloads about 2 GB of map data. All data and results stay in `~/tower-cache/`.

```bash
uv run tower/build.py all --quality draft     # about 2 min once the map data is there; final: about 25 min and 21 GB of memory
uv run tower/build.py render --only day       # one light only, then pack
uv run tower/build.py pack                    # only haze, brightness and tiles
```

| Step | What it does |
|---|---|
| `fetch` | Downloads terrain, houses, aerial pictures, roads and lamps |
| `scene` | Prepares terrain, houses, forest and lamps |
| `render` | Day, dusk, night and distance images in Blender |
| `pack` | Haze, tiles, lamp list and `manifest.json`, in `~/tower-cache/out/` |

New pictures: copy the new dated folder (without `preview/`) from `~/tower-cache/out/` to `public/pictures/`, then replace `manifest.json` there and remove the old folder. Files in dated folders are cached for a year, so never change one in place. `TOWER`, `PICTURE_LIGHT` and `DAY_LIGHT` in `tower.js` repeat values of `scene.toml`: change both.

## Sources and licences

Copyright (C) 2026 realpxl. The code in this repo is free software under the GNU General Public License, version 2 only (`LICENSE`), without any warranty. These parts come from others and keep their own terms:

- **Aircraft models** (`models/`, `public/models/`): [Flightradar24/fr24-3d-models](https://github.com/Flightradar24/fr24-3d-models), made from FlightGear models, GPL 2 (`public/models/LICENSE`). Changed: real size, one direction, fewer triangles, no textures.
- **Landscape:** made from data by swisstopo, the City of Zurich and [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). `lamps.json` and the runway lamps in `tower.js` (`RUNWAYS`) contain data derived from OpenStreetMap and are available under the ODbL. Lamp brightness and many lamps outside the city are invented.
- **Font** (`public/fonts/`): Archivo, SIL Open Font License (`public/fonts/OFL.txt`).
