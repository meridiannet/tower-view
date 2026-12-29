'use strict';
// Loaded after tower.js and in the same scope: do not declare a name that tower.js already uses.
const live = new Map();   // Mode S address -> aircraft
let feedText = 'Looking for aircraft';
let routes = {};          // callsign -> usual route { from, to }, each with code and city

// ICAO type code to a model. Types without one get a simple shape by ADS-B category
const BY_CATEGORY = { A1: '~light', A2: '~jet', A4: '~heavy', A5: '~heavy', A7: '~heli' };
const shapeFor = r => SHAPES[r.t] ? r.t : SHAPE_ALIAS[r.t] || BY_CATEGORY[r.category] || '~airliner';

// Where the aircraft should be now, flying straight on from its last report
function expected(ac, now) {
  const p = lin(ac.fix.P, 1, ac.fix.v, clamp((now - ac.fix.at) / 1000, 0, 60));
  p[2] = Math.max(p[2], altToZ(GROUND34) - sag(p[0] ** 2 + p[1] ** 2));   // never below the runway
  return p;
}

function takeIn(list, age) {
  const now = performance.now();
  for (const r of list) {
    if (r.lat == null || r.lon == null || !Number.isFinite(r.alt_baro)) continue;   // alt_baro is "ground" on the ground
    let ac = live.get(r.hex);
    const first = !ac;
    if (first) live.set(r.hex, ac = newAircraft(r.hex, shapeFor(r)));
    const track = r.track ?? ac.hdg, gs = r.gs || 0, vr = r.baro_rate ?? r.geom_rate ?? 0;   // degrees, kt, ft/min
    const feet = Number.isFinite(r.alt_geom) ? r.alt_geom - GEOID_FT : r.alt_baro;
    Object.assign(ac, {
      callsign: (r.flight || '').trim() || r.r || r.hex, alt: r.alt_baro, gs, vr, track, seenAt: now, gone: false,
      fix: {
        at: now - (age + (r.seen_pos || 0)) * 1000,
        P: fromTower(r.lat, r.lon, feet * FT),
        v: [Math.sin(track * DEG) * gs * KT, Math.cos(track * DEG) * gs * KT, vr * FT / 60],
      },
    });
    ac.tailOf = ac.callsign.slice(0, 3);   // airline, for the colour of the tail
    if (first) { ac.P = expected(ac, now); ac.hdg = track; }
  }
}

useFlights({
  list: () => [...live.values()],
  step(dt, now) {
    const k = 1 - Math.exp(-dt);   // glide to the new position instead of jumping
    for (const ac of live.values()) {
      if (now - ac.seenAt > 45000) ac.gone = true;
      ac.P = lin(lin(ac.P, 1, ac.fix.v, dt), 1 - k, expected(ac, now), k);
      ac.hdg += angDiff(ac.track, ac.hdg) * k;
      attitude(ac, ac.gs * KT, ac.vr * FT / 60, 0, dt);
      setLamps(ac, dt);
      ac.fade = clamp(ac.fade + (ac.gone ? -dt : dt) / 2, 0, 1);
      if (ac.gone && !ac.fade) live.delete(ac.id);
    }
  },
  clock: now => now / 1000,
  caption(ac) {
    const r = routes[ac.callsign], place = a => `${esc(a.city)} (${esc(a.code)})`;
    return { cls: '', html: `<b>${esc(ac.callsign)}</b>${r ? ` ${place(r.from)} → ${place(r.to)}` : ''}` };
  },
  short(ac) {
    const r = routes[ac.callsign];
    return r ? `${ac.callsign} ${r.from.code}→${r.to.code}` : ac.callsign;
  },
  status: () => feedText || weatherText,
  oneRunway: true,
});

$('flights').hidden = true;   // the buttons for simulated flights
async function poll() {
  if (document.hidden) return;   // nobody is looking, so ask for nothing
  try {
    const d = await (await fetch('/api/flights', { cache: 'no-store' })).json();
    // Both services want to be named, with a link
    $('flightCredit').innerHTML = `Flight data: <a href="https://${esc(d.source)}" target="_blank" rel="noopener">${esc(d.source)}</a>, routes: <a href="https://www.adsbdb.com" target="_blank" rel="noopener">adsbdb.com</a>, weather: <a href="https://aviationweather.gov" target="_blank" rel="noopener">aviationweather.gov</a>.`;
    $('startFlightCredit').textContent = `Flights: ${d.source}.`;
    if (d.error) throw new Error(d.error);
    routes = d.routes || {};
    takeIn(d.ac, d.age);
    feedText = '';
  } catch (e) { console.error('Flights:', e); feedText = 'No live data, retrying'; }
}
poll();
setInterval(poll, 5000);
document.addEventListener('visibilitychange', poll);
