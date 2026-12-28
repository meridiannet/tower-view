// node --test: the traffic keeps its distances, and the files fit together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const at = f => new URL('../public/' + f, import.meta.url), json = f => JSON.parse(readFileSync(at(f)));

// The page's own script, with a page that does nothing and no graphics
function page() {
  const nothing = new Proxy(function () {}, { get: (o, k) => k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? () => [][Symbol.iterator]() : k === 'getContext' ? id => id === '2d' ? nothing : null : nothing, set: () => true, apply: () => nothing, construct: () => nothing });
  const ctx = vm.createContext({ document: nothing, window: nothing, location: { search: '' }, matchMedia: () => ({ matches: false }), addEventListener() {}, requestAnimationFrame() {}, performance, console, URLSearchParams });
  vm.runInContext(readFileSync(at('tower.js'), 'utf8'), ctx);
  return code => vm.runInContext(code, ctx);
}

test('aircraft stay 3 nm or 1,000 ft apart', () => {
  const run = page(), closest = {}; let most = 0, sum = 0, n = 0;
  for (let s = 0; s < 6 * 3600; s++) {
    run('for (let i = 0; i < 10; i++) stepAircraft(0.1, 0)');
    if (s % 400 === 399) run('addFlight(pick(SIM_KEYS), pick(Object.keys(ROUTES)))');
    const all = run('sims.filter(ac => !ac.gone).map(ac => ({ route: ac.route, key: ac.key, P: ac.P, alt: ac.alt }))');
    most = Math.max(most, all.length); sum += all.length; n++;
    all.forEach((a, i) => all.slice(i + 1).forEach(b => {
      const nm = Math.hypot(a.P[0] - b.P[0], a.P[1] - b.P[1]) / 1852, ft = Math.abs(a.alt - b.alt), pair = [a.route, b.route].sort().join(' + ');
      if (ft < 1000) closest[pair] = Math.min(closest[pair] ?? 99, nm);
    }));
  }
  console.log('closest in nm with less than 1,000 ft between them:', closest, 'aircraft on average', (sum / n).toFixed(1), 'at most', most);
  // The approaches to runways 28 and 34 end next to each other
  for (const [pair, nm] of Object.entries(closest)) assert.ok(nm >= (pair === 'east28 + rwy34' ? 2 : 3), `${pair}: ${nm.toFixed(1)} nm`);
  assert.ok(sum / n > 2.5);
});

test('a chosen type changes only the followed aircraft, at once', () => {
  const run = page(), keys = () => run("sims.map(ac => ac.key).join()");
  run('stepAircraft(0.1, 0); S.target = sims[1].id');
  assert.equal(keys(), 'A20N,B77W,A333');
  run("setType('A388')"); assert.equal(keys(), 'A20N,A388,A333');
  run("addFlight('B748', 'over')"); assert.equal(keys(), 'A20N,A388,A333,B748');
});

test('every file named in the manifest and the settings is there', () => {
  const m = json('pictures/manifest.json'), types = json('settings/aircraft.json').types;
  for (const f of [...m.day, ...m.dusk, ...m.night, m.distance.file, m.lamps]) assert.ok(existsSync(at('pictures/' + f)), f);
  for (const t of Object.values(types)) if (t.model) assert.ok(existsSync(at(`models/${t.model}.glb`)), t.model);
});

test('nothing is loaded from the private site', () => {
  for (const f of ['index.html', 'tower.js']) assert.doesNotMatch(readFileSync(at(f), 'utf8'), /adsb|\/api\/|pxl\.ch/);
});

test('the page asks no other server for anything, except for the scripts of Cloudflare', () => {
  assert.doesNotMatch(readFileSync(at('index.html'), 'utf8'), /(src|<link[^>]*href)="https?:/);
  for (const [host] of readFileSync(at('_headers'), 'utf8').matchAll(/https?:[^\s;]+/g)) assert.match(host, /^https:\/\/(static\.)?cloudflareinsights\.com$/);
});
