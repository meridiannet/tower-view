'use strict';
// ---------------------------------------------------------------------------
// Addresses. Moving to another host changes only this block.
// ---------------------------------------------------------------------------
const SOURCES = {
  assets: '/pictures/',                      // manifest.json plus one dated folder per render
  models: '/models/',                        // aircraft, one .glb each
  settings: '/settings/',                    // light-timings.json and aircraft.json
};

// ---------------------------------------------------------------------------
// Place. All positions are metres from the eye on the tower: x true east,
// y true north, z up, as in tower/common.py. Mirrors tower/scene.toml, as does
// PICTURE_LIGHT: a test compares both.
// ---------------------------------------------------------------------------
const TOWER = { lat: 47.369759, lon: 8.598976, eye: 726.6 };
const PICTURE_LIGHT = { sunAz: 298, sunEl: 4, hazeKm: { dusk: 30, night: 40 }, hazeLight: { dusk: [0.58, 0.68, 0.92], night: [0.7, 0.7, 0.7] } };
const DAY_LIGHT = { sunAz: 125, sunEl: 42, hazeKm: 45, hazeLight: [0.8, 0.88, 1] };
const LAKES = { greifensee: 435.2, zurich: 405.7 };   // surface, metres above sea level, measured in the distance image
// Landing thresholds, where the green lamps are. The asphalt of runway 34 starts 460 m before its own
const THR34 = { lat: 47.44928, lon: 8.55414 }, THR16 = { lat: 47.47571, lon: 8.53594 };
const THR28 = { lat: 47.4566, lon: 8.57045 }, THR10 = { lat: 47.45894, lon: 8.53748 };
const NM = 1852, FT = 0.3048, KT = 0.514444, DEG = Math.PI / 180;
const GEOID_FT = 157;           // WGS84 ellipsoid to mean sea level around Zurich
const EARTH_R = 6371000, REFRACTION = 0.87;           // apparent drop = REFRACTION * d^2 / earth diameter
const LANDING_LIGHTS_FT = 10000;
const GEAR_FT = 3900;           // nose-gear lamps come on about here on approach

// ---------------------------------------------------------------------------
// Flash timing per type group. Cycle in ms, on/gap in % of the cycle. Both pages read
// settings/light-timings.json; these values only count if it is missing or a value in it is invalid.
// ---------------------------------------------------------------------------
const STATUS_TEXT = { confirmed: 'Light timing confirmed', partial: 'Light timing partly confirmed', unconfirmed: 'Light timing not confirmed' };
const one = (mode = 'classic-flash', on1 = 4) => ({ mode, pulses: 1, cycleMs: 1000, on1 });
const two = () => ({ mode: 'classic-flash', pulses: 2, cycleMs: 1000, on1: 4, gap: 9, on2: 4 });
const beacon = (mode, on1, delayMs) => ({ mode, cycleMs: 1000, on1, delayMs });
const TYPES = [
  { id: 'a320_family', label: 'A320ceo, A380', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 994, on1: 4, gap: 12.4, on2: 4 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 994, on1: 4, delayMs: -500 } },
  { id: 'a320neo', label: 'A320neo', status: 'partial',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 994, on1: 4, gap: 12.4, on2: 4 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 994, on1: 4, delayMs: -500 } },
  { id: 'a330ceo', label: 'A330ceo', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 994, on1: 4, gap: 12.4, on2: 4 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 994, on1: 4, delayMs: -300 } },
  { id: 'a330neo', label: 'A330neo', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 1094, on1: 3.7, gap: 8.7, on2: 3.7 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 1094, on1: 6.6, delayMs: -300 } },
  { id: 'a340', label: 'A340', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 994, on1: 4, gap: 12.4, on2: 4 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 994, on1: 4, delayMs: -300 } },
  { id: 'a350', label: 'A350', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 2, cycleMs: 1395, on1: 2.9, gap: 6.2, on2: 2.9 },
    tail: one(),
    beacon: { mode: 'short-led', cycleMs: 1395, on1: 6.6, delayMs: -400 } },
  { id: 'a220', label: 'A220', status: 'partial',
    wingtip: { mode: 'classic-flash', pulses: 1, cycleMs: 1020, on1: 3.9 },
    tail: { mode: 'classic-flash', pulses: 1, cycleMs: 1020, on1: 3.9 },
    beacon: { mode: 'short-led', cycleMs: 1020, on1: 17.3, delayMs: -200 } },
  { id: 'e190', label: 'E190 and E2', status: 'unconfirmed',
    wingtip: one(), tail: one(), beacon: beacon('short-led', 8, -200) },
  { id: '737ng', label: '737NG', status: 'confirmed',
    wingtip: one(), tail: one(), beacon: beacon('short-led', 8, -300) },
  { id: '737max', label: '737 MAX', status: 'confirmed',
    wingtip: one(), tail: one(), beacon: beacon('glowing-led', 45, -300) },
  { id: '767', label: '767', status: 'confirmed',
    wingtip: one(), tail: one(), beacon: beacon('short-led', 8, -300) },
  { id: '777', label: '777', status: 'confirmed',
    wingtip: { mode: 'classic-flash', pulses: 1, cycleMs: 1420, on1: 2.8 },
    tail: { mode: 'classic-flash', pulses: 1, cycleMs: 1420, on1: 2.8 },
    beacon: { mode: 'short-led', cycleMs: 1420, on1: 2.8, delayMs: -300 } },
  { id: '787', label: '787', status: 'confirmed',
    wingtip: { mode: 'short-led', pulses: 1, cycleMs: 1411, on1: 20.2 },
    tail: { mode: 'short-led', pulses: 1, cycleMs: 1411, on1: 20.2 },
    beacon: { mode: 'short-led', cycleMs: 1424, on1: 16.7, delayMs: -300 } },
  { id: 'generic', label: 'All other types', status: 'unconfirmed',
    wingtip: one(), tail: one(), beacon: beacon('short-led', 8, -300) },
];
const TYPE_BY_ID = Object.fromEntries(TYPES.map(t => [t.id, t]));
const timing = Object.fromEntries(TYPES.map(t => [t.id, { wingtip: t.wingtip, tail: t.tail, beacon: t.beacon }]));
const MODES = { 'classic-flash': 'Xenon', 'short-led': 'Short LED', 'glowing-led': 'Glowing LED' };
// ---------- Shared with the other page, keep both the same (a test compares them) ----------
const LIMITS = { cycleMs: [500, 2000], on1: [2, 60], gap: [2, 40], on2: [2, 30], delayMs: [-1000, 0] };
// Milliseconds are whole numbers, percentages keep one decimal
const fitLimit = (k, v) => clamp(k.endsWith('Ms') ? Math.round(v) : Math.round(v * 10) / 10, ...LIMITS[k]);

function cleanLight(raw, def, group) {
  const src = { ...def, ...(raw && typeof raw === 'object' ? raw : {}) }, out = {};
  out.mode = MODES[src.mode] ? src.mode : def.mode;
  const num = (k, d) => fitLimit(k, Number.isFinite(+src[k]) ? +src[k] : d);
  out.cycleMs = num('cycleMs', 1000);
  out.on1 = num('on1', 5);
  if (group === 'beacon') { out.delayMs = num('delayMs', 0); return out; }
  out.pulses = +src.pulses === 2 ? 2 : 1;
  if (src.gap !== undefined || out.pulses === 2) { out.gap = num('gap', 9); out.on2 = num('on2', 4); }
  return out;
}
// One type from settings/light-timings.json. A missing or invalid value falls back to the built-in one
function fileTiming(raw, t) {
  const valid = src => Object.fromEntries(Object.entries(src && typeof src === 'object' ? src : {}).filter(([k, v]) =>
    LIMITS[k] ? typeof v === 'number' && v >= LIMITS[k][0] && v <= LIMITS[k][1] : k === 'mode' ? Object.keys(MODES).includes(v) : k === 'pulses' && (v === 1 || v === 2)));
  const s = raw && typeof raw === 'object' ? raw : {};
  return { wingtip: cleanLight(valid(s.wingtipStrobe), t.wingtip, 'wingtip'), tail: cleanLight(valid(s.tailStrobe), t.tail, 'tail'), beacon: cleanLight(valid(s.beacon), t.beacon, 'beacon') };
}
// ---------- End of the shared part ----------

// ---------------------------------------------------------------------------
// Airframes, metres. [timing, name, length, span, fuselage radius, sweep deg,
//  engine y positions, engine radius, wingtip style, options]
// Dimensions are published figures; everything else in the mesh is derived.
// aft: where the white rear navigation light sits (tail cone or wingtips).
// ---------------------------------------------------------------------------
const SHAPES = {
  A318: ['a320_family', 'A318', 31.4, 34.1, 1.98, 27, [5.75], 1.1, 'fence'],
  A319: ['a320_family', 'A319', 33.8, 35.8, 1.98, 27, [5.75], 1.1, 'sharklet'],
  A320: ['a320_family', 'A320', 37.6, 35.8, 1.98, 27, [5.75], 1.1, 'sharklet'],
  A321: ['a320_family', 'A321', 44.5, 35.8, 1.98, 27, [5.75], 1.1, 'sharklet'],
  A19N: ['a320neo', 'A319neo', 33.8, 35.8, 1.98, 27, [5.75], 1.3, 'sharklet'],
  A20N: ['a320neo', 'A320neo', 37.6, 35.8, 1.98, 27, [5.75], 1.3, 'sharklet'],
  A21N: ['a320neo', 'A321neo', 44.5, 35.8, 1.98, 27, [5.75], 1.3, 'sharklet'],
  A332: ['a330ceo', 'A330-200', 58.8, 60.3, 2.82, 32, [9.4], 1.6, 'canted'],
  A333: ['a330ceo', 'A330-300', 63.7, 60.3, 2.82, 32, [9.4], 1.6, 'canted'],
  A338: ['a330neo', 'A330-800', 58.8, 64, 2.82, 32, [9.4], 1.75, 'curved'],
  A339: ['a330neo', 'A330-900', 63.7, 64, 2.82, 32, [9.4], 1.75, 'curved'],
  A342: ['a340', 'A340-200', 59.4, 60.3, 2.82, 32, [9.4, 19.2], 1.15, 'canted'],
  A343: ['a340', 'A340-300', 63.7, 60.3, 2.82, 32, [9.4, 19.2], 1.15, 'canted'],
  A346: ['a340', 'A340-600', 75.4, 63.5, 2.82, 33, [9.4, 19.2], 1.4, 'canted'],
  A359: ['a350', 'A350-900', 66.8, 64.8, 2.98, 34, [10.5], 1.85, 'curved'],
  A35K: ['a350', 'A350-1000', 73.8, 64.8, 2.98, 34, [10.5], 1.85, 'curved'],
  BCS1: ['a220', 'A220-100', 35, 35.1, 1.8, 27, [5.6], 1.2, 'canted'],
  BCS3: ['a220', 'A220-300', 38.7, 35.1, 1.8, 27, [5.6], 1.2, 'canted'],
  E170: ['e190', 'E170', 29.9, 26, 1.6, 25, [4.4], 0.9, 'canted'],
  E75L: ['e190', 'E175', 31.7, 28.7, 1.6, 25, [4.4], 0.9, 'canted'],
  E190: ['e190', 'E190', 36.2, 28.7, 1.6, 25, [4.9], 0.95, 'canted'],
  E195: ['e190', 'E195', 38.7, 28.7, 1.6, 25, [4.9], 0.95, 'canted'],
  E290: ['e190', 'E190-E2', 36.2, 33.7, 1.6, 26, [5.1], 1.15, 'raked'],
  E295: ['e190', 'E195-E2', 41.5, 35.1, 1.6, 26, [5.1], 1.15, 'raked'],
  B737: ['737ng', '737-700', 33.6, 35.8, 1.9, 27, [4.83], 1.05, 'blended', { aft: 'tips' }],
  B738: ['737ng', '737-800', 39.5, 35.8, 1.9, 27, [4.83], 1.05, 'blended', { aft: 'tips' }],
  B739: ['737ng', '737-900', 42.1, 35.8, 1.9, 27, [4.83], 1.05, 'blended', { aft: 'tips' }],
  B37M: ['737max', '737 MAX 7', 35.6, 35.9, 1.9, 27, [4.9], 1.2, 'split', { aft: 'tips' }],
  B38M: ['737max', '737 MAX 8', 39.5, 35.9, 1.9, 27, [4.9], 1.2, 'split', { aft: 'tips' }],
  B39M: ['737max', '737 MAX 9', 42.2, 35.9, 1.9, 27, [4.9], 1.2, 'split', { aft: 'tips' }],
  B752: ['generic', '757-200', 47.3, 38, 1.9, 27, [6.5], 1.2, 'none', { aft: 'tips' }],
  B753: ['generic', '757-300', 54.4, 38, 1.9, 27, [6.5], 1.2, 'none', { aft: 'tips' }],
  B762: ['767', '767-200', 48.5, 47.6, 2.5, 33, [7.9], 1.4, 'none', { aft: 'tips' }],
  B763: ['767', '767-300', 54.9, 47.6, 2.5, 33, [7.9], 1.4, 'none', { aft: 'tips' }],
  B764: ['767', '767-400', 61.4, 51.9, 2.5, 33, [7.9], 1.4, 'raked', { aft: 'tips' }],
  B772: ['777', '777-200', 63.7, 60.9, 3.1, 34, [9.8], 1.9, 'none', { aft: 'tips' }],
  B77L: ['777', '777-200LR', 63.7, 64.8, 3.1, 34, [9.8], 2, 'raked', { aft: 'tips' }],
  B773: ['777', '777-300', 73.9, 60.9, 3.1, 34, [9.8], 1.9, 'none', { aft: 'tips' }],
  B77W: ['777', '777-300ER', 73.9, 64.8, 3.1, 34, [9.8], 2, 'raked', { aft: 'tips' }],
  B788: ['787', '787-8', 56.7, 60.1, 2.9, 35, [9.7], 1.8, 'raked', { aft: 'tips' }],
  B789: ['787', '787-9', 62.8, 60.1, 2.9, 35, [9.7], 1.8, 'raked', { aft: 'tips' }],
  B78X: ['787', '787-10', 68.3, 60.1, 2.9, 35, [9.7], 1.8, 'raked', { aft: 'tips' }],
  B744: ['generic', '747-400', 70.7, 64.4, 3.25, 40, [11.7, 21], 1.35, 'canted', { tall: 1.12 }],
  B748: ['generic', '747-8', 76.3, 68.4, 3.25, 40, [11.7, 21], 1.5, 'raked', { tall: 1.12 }],
  A388: ['a320_family', 'A380', 72.7, 79.8, 3.57, 36, [14.9, 25.7], 1.6, 'fence', { tall: 1.18, decks: 2 }],
  CRJ7: ['generic', 'CRJ700', 32.3, 23.2, 1.35, 27, [], 0.75, 'canted', { rear: true, ttail: true }],
  CRJ9: ['generic', 'CRJ900', 36.2, 24.9, 1.35, 27, [], 0.75, 'canted', { rear: true, ttail: true }],
  AT76: ['generic', 'ATR 72', 27.2, 27.1, 1.4, 3, [4.1], 0.55, 'none', { high: true, ttail: true, prop: true }],
  DH8D: ['generic', 'Dash 8', 32.8, 28.4, 1.35, 3, [4.4], 0.6, 'none', { high: true, ttail: true, prop: true }],
  PC12: ['generic', 'PC-12', 14.4, 16.3, 0.85, 4, [], 0, 'canted', { ttail: true, small: true }],
  '~jet': ['generic', 'Business jet', 20.9, 19.6, 1.15, 28, [], 0.6, 'canted', { rear: true, ttail: true, small: true }],
  '~light': ['generic', 'Light aircraft', 8.3, 11, 0.6, 2, [], 0, 'none', { high: true, small: true }],
  '~heli': ['generic', 'Helicopter', 12, 2.4, 1.0, 0, [], 0, 'none', { heli: true, small: true }],
  '~airliner': ['generic', 'Airliner', 39, 35, 1.9, 27, [5.4], 1.1, 'canted'],
  '~heavy': ['generic', 'Wide-body', 64, 61, 2.9, 32, [9.6], 1.7, 'canted'],
};
// Published wing areas, m2, where the general formula is more than about 10% off
const WING_AREA = { A318: 122.6, A319: 122.6, A320: 122.6, A321: 122.6, A19N: 122.6, A20N: 122.6, A21N: 122.6, B737: 124.6, B738: 124.6, B739: 124.6,
  B37M: 127, B38M: 127, B39M: 127, BCS1: 112.3, BCS3: 112.3, E170: 72.7, E290: 103, E295: 103, B752: 185.3, B753: 185.3, B762: 283.3, B763: 283.3, A388: 845 };
const SHAPE_ALIAS = {
  A306: '~heavy', A310: '~heavy', A345: 'A346', B736: 'B737', B3XM: 'B39M', B742: 'B744',
  CRJ2: 'CRJ9', CRJX: 'CRJ9', E145: 'CRJ9', E75S: 'E75L', F100: 'CRJ9', AT72: 'AT76', AT75: 'AT76',
  AT45: 'AT76', AT46: 'AT76', DH8A: 'DH8D', DH8C: 'DH8D', C172: '~light', C152: '~light', C182: '~light',
  DA40: '~light', DV20: '~light', P28A: '~light', SR20: '~light', SR22: '~light',
};
// Fin colours by ICAO airline prefix, linear RGB. Only a tint: no logos except the Swiss cross and Emirates' flag tail (drawn in the mesh shader).
const LIVERY = {
  SWR: [0.62, 0.012, 0.016], EDW: [0.55, 0.015, 0.05], OAW: [0.5, 0.02, 0.1], DLH: [0.006, 0.014, 0.07], AUA: [0.6, 0.02, 0.02],
  EZY: [0.8, 0.13, 0.005], EZS: [0.8, 0.13, 0.005], EJU: [0.8, 0.13, 0.005], BAW: [0.02, 0.05, 0.25], AFR: [0.04, 0.06, 0.3],
  KLM: [0.01, 0.35, 0.7], THY: [0.55, 0.01, 0.015], UAE: [0.35, 0.03, 0.02], QTR: [0.16, 0.008, 0.035], SIA: [0.01, 0.025, 0.12],
  ETD: [0.4, 0.27, 0.1], IBE: [0.6, 0.06, 0.01], TAP: [0.05, 0.3, 0.08], SAS: [0.01, 0.02, 0.16], FIN: [0.02, 0.04, 0.25],
  UAL: [0.01, 0.04, 0.28], AAL: [0.12, 0.05, 0.12], DAL: [0.3, 0.012, 0.03], ACA: [0.02, 0.02, 0.02], PGT: [0.8, 0.3, 0.01],
  VLG: [0.7, 0.5, 0.01], CFG: [0.75, 0.42, 0.03], KMM: [0.5, 0.02, 0.03], LOT: [0.02, 0.05, 0.2], BEL: [0.01, 0.03, 0.12],
};

// ---------------------------------------------------------------------------
// Bright stars: right ascension (h), declination (deg), magnitude, tint
// (b blue-white, w white, y yellow, o orange, r red). J2000.
// ---------------------------------------------------------------------------
const STARS = `6.752 -16.72 -1.46 b|14.261 19.18 -0.05 o|18.616 38.78 0.03 b|5.278 46.0 0.08 y|5.242 -8.2 0.13 b|7.655 5.22 0.38 w|5.919 7.41 0.5 r
19.846 8.87 0.77 w|4.599 16.51 0.86 o|13.42 -11.16 0.97 b|16.49 -26.43 1.0 r|7.755 28.03 1.14 o|22.961 -29.62 1.16 w|20.69 45.28 1.25 b|10.139 11.97 1.35 b
6.977 -28.97 1.5 b|7.577 31.89 1.58 w|5.419 6.35 1.64 b|5.438 28.61 1.65 b|5.604 -1.2 1.69 b|5.679 -1.94 1.77 b|12.9 55.96 1.77 w|3.405 49.86 1.79 y
11.062 61.75 1.79 o|7.14 -26.39 1.84 y|13.792 49.31 1.86 b|18.403 -34.38 1.85 b|5.992 44.95 1.9 w|6.629 16.4 1.93 w|2.53 89.26 1.98 y|6.378 -17.96 1.98 b
9.46 -8.66 1.98 o|2.12 23.46 2.0 o|10.333 19.84 2.01 o|0.727 -17.99 2.02 o|13.399 54.93 2.04 w|18.921 -26.3 2.05 b|0.14 29.09 2.06 b|1.162 35.62 2.06 r
5.796 -9.67 2.06 b|17.582 12.56 2.07 w|14.845 74.16 2.08 o|3.136 40.96 2.12 b|2.065 42.33 2.1 o|11.818 14.57 2.13 w|15.578 26.71 2.23 w|0.675 56.54 2.24 o
20.37 40.26 2.23 w|17.943 51.49 2.23 o|5.533 -0.3 2.23 b|0.153 59.15 2.28 w|11.031 56.38 2.37 w|14.75 27.07 2.37 o|21.736 9.88 2.39 o|11.897 53.69 2.44 w
23.063 28.08 2.42 r|7.402 -29.3 2.45 b|0.945 60.72 2.47 b|21.31 62.59 2.51 w|23.079 15.21 2.49 b|20.77 33.97 2.48 o|3.038 4.09 2.53 r|11.235 20.52 2.56 w
1.91 20.81 2.64 w|5.995 37.21 2.62 w|1.43 60.24 2.68 w|13.911 18.4 2.68 y|4.95 33.17 2.69 o|19.771 10.61 2.72 o|12.694 -1.45 2.74 w|15.738 6.43 2.65 o
5.59 -5.91 2.77 b|17.507 52.3 2.79 y|0.22 15.18 2.83 b|3.902 31.88 2.85 b|3.791 24.11 2.87 b|3.964 40.01 2.89 b|7.452 8.29 2.9 b|19.749 45.13 2.87 w
12.934 38.32 2.89 b|6.383 22.51 2.88 r|3.08 53.51 2.93 y|13.036 10.96 2.83 y|21.526 -5.57 2.91 y|22.096 -0.32 2.96 y|2.159 34.99 3.0 w|3.72 47.79 3.01 b
6.732 25.13 2.98 y|5.627 21.14 3.0 b|9.764 23.77 2.98 y|15.345 71.83 3.05 w|12.257 57.03 3.31 w|4.477 15.87 3.4 w|4.33 15.63 3.65 y|4.382 17.54 3.76 y
5.585 9.93 3.39 b|4.83 6.96 3.19 w|2.722 3.24 3.47 w|22.691 10.83 3.4 b|1.906 63.67 3.38 b|18.835 33.36 3.45 w|18.982 32.69 3.24 b|19.512 27.96 3.08 o
16.688 31.6 2.81 y|17.25 24.84 3.14 w|17.0 30.93 3.92 w|10.122 16.76 3.52 w|10.278 23.42 3.44 w|8.745 18.15 3.94 o|23.655 77.63 3.21 o|22.828 66.2 3.5 o
3.819 24.05 3.63 b|3.747 24.11 3.7 b|3.763 24.37 3.87 b|3.772 23.95 4.18 b|7.335 21.98 3.53 w|7.068 20.57 4.0 y|6.755 12.9 3.36 w|7.743 24.4 3.57 y`
  .split(/[|\n]/).map(s => s.trim().split(' ')).map(a => ({ ra: +a[0], dec: +a[1], mag: +a[2], tint: a[3] }));
const TINT = { b: [0.72, 0.83, 1], w: [0.95, 0.96, 1], y: [1, 0.92, 0.74], o: [1, 0.76, 0.48], r: [1, 0.58, 0.32] };

// ---------------------------------------------------------------------------
// Small maths
// ---------------------------------------------------------------------------
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lin = (a, s, b, t) => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
const angDiff = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;
const azEl = (az, el) => [Math.sin(az * DEG) * Math.cos(el * DEG), Math.cos(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG)];
const azOf = p => (Math.atan2(p[0], p[1]) / DEG + 360) % 360;
const elOf = p => Math.atan2(p[2], Math.hypot(p[0], p[1])) / DEG;
const toNm = (lat, lon) => [(lon - TOWER.lon) * 60 * Math.cos(TOWER.lat * DEG), (lat - TOWER.lat) * 60];
function hash(str) { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------------------
// Flash envelope: 0..1 brightness of a light at time t (ms). The tail after
// each pulse is lamp decay plus the short persistence of the eye.
// ---------------------------------------------------------------------------
const LAMP = {
  'classic-flash': { rise: 0, decay: 17, power: 1 },
  'short-led': { rise: 14, decay: 24, power: 0.75 },
  'glowing-led': { rise: 95, decay: 52, power: 0.5 },
};
function pulse(dt, on, lamp) {
  if (dt < 0) return 0;
  const peak = lamp.rise ? smooth(0, lamp.rise, Math.min(dt, on)) : 1;
  return dt <= on ? peak : peak * Math.exp(-(dt - on) / lamp.decay);
}
function envelope(cfg, t) {
  const C = cfg.cycleMs, lamp = LAMP[cfg.mode], on1 = cfg.on1 / 100 * C;
  const x = ((t - (cfg.delayMs || 0)) % C + C) % C;
  let v = Math.max(pulse(x, on1, lamp), pulse(x + C, on1, lamp));
  if (cfg.pulses === 2) {
    const s = (cfg.on1 + cfg.gap) / 100 * C, on2 = cfg.on2 / 100 * C;
    v = Math.max(v, pulse(x - s, on2, lamp), pulse(x + C - s, on2, lamp));
  }
  return v * lamp.power;
}

// ---------------------------------------------------------------------------
// Sun, moon and sidereal time (low-precision almanac formulas, ~0.3 deg)
// ---------------------------------------------------------------------------
function eqToDir(raDeg, decDeg, lst) {
  const H = (lst - raDeg) * DEG, d = decDeg * DEG, p = TOWER.lat * DEG;
  return [-Math.cos(d) * Math.sin(H),
    Math.cos(p) * Math.sin(d) - Math.sin(p) * Math.cos(d) * Math.cos(H),
    Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H)];
}
function almanac(ms) {
  const n = ms / 86400000 + 2440587.5 - 2451545, s = a => Math.sin(a * DEG);
  const lst = (280.46061837 + 360.98564736629 * n + TOWER.lon) % 360, ob = 23.439 * DEG;
  const ecl = (l, b) => {
    l *= DEG; b *= DEG;
    const x = Math.cos(b) * Math.cos(l);
    const y = Math.cos(ob) * Math.cos(b) * Math.sin(l) - Math.sin(ob) * Math.sin(b);
    const z = Math.sin(ob) * Math.cos(b) * Math.sin(l) + Math.cos(ob) * Math.sin(b);
    return eqToDir(Math.atan2(y, x) / DEG, Math.asin(z) / DEG, lst);
  };
  const g = 357.528 + 0.9856003 * n;
  const sunL = 280.46 + 0.9856474 * n + 1.915 * s(g) + 0.02 * s(2 * g);
  const L = 218.316 + 13.176396 * n, M = 134.963 + 13.064993 * n, F = 93.272 + 13.22935 * n, D = 297.85 + 12.190749 * n;
  const moonL = L + 6.289 * s(M) + 1.274 * s(2 * D - M) + 0.658 * s(2 * D) - 0.186 * s(g);
  const sun = ecl(sunL, 0), moon = ecl(moonL, 5.128 * s(F));
  return { lst, sun, moon, phase: (1 - dot(sun, moon)) / 2, planets: planets(n / 36525, lst) };
}
// Planets from JPL's approximate Keplerian elements (1800-2050), good to a few
// arcminutes: a, e, I, L, perihelion, node, each followed by its rate per century.
const ORBITS = {
  Earth: [1.00000261, 0.00000562, 0.01671123, -0.00004392, -0.00001531, -0.01294668, 100.46457166, 35999.37244981, 102.93768193, 0.32327364, 0, 0],
  Mercury: [0.38709927, 0.00000037, 0.20563593, 0.00001906, 7.00497902, -0.00594749, 252.2503235, 149472.67411175, 77.45779628, 0.16047689, 48.33076593, -0.12534081],
  Venus: [0.72333566, 0.0000039, 0.00677672, -0.00004107, 3.39467605, -0.0007889, 181.9790995, 58517.81538729, 131.60246718, 0.00268329, 76.67984255, -0.27769418],
  Mars: [1.52371034, 0.00001847, 0.0933941, 0.00007882, 1.84969142, -0.00813131, -4.55343205, 19140.30268499, -23.94362959, 0.44441088, 49.55953891, -0.29257343],
  Jupiter: [5.202887, -0.00011607, 0.04838624, -0.00013253, 1.30439695, -0.00183714, 34.39644051, 3034.74612775, 14.72847983, 0.21252668, 100.47390909, 0.20469106],
  Saturn: [9.53667594, -0.0012506, 0.05386179, -0.00050991, 2.48599187, 0.00193609, 49.95424423, 1222.49362201, 92.59887831, -0.41897216, 113.66242448, -0.28867794],
};
// Brightness by phase angle i (degrees)
const PLANET_MAG = {
  Mercury: i => -0.42 + 0.038 * i - 0.000273 * i * i + 2e-6 * i ** 3, Venus: i => -4.4 + 0.0009 * i + 0.000239 * i * i - 6.5e-7 * i ** 3,
  Mars: i => -1.52 + 0.016 * i, Jupiter: i => -9.4 + 0.005 * i, Saturn: i => -8.88 + 0.044 * i,
};
function helio(o, T) {
  const [a, e, I, L, w, N] = [0, 2, 4, 6, 8, 10].map(k => o[k] + o[k + 1] * T);
  const M = ((L - w) % 360) * DEG; let E = M; for (let k = 0; k < 7; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), p = (w - N) * DEG, n = N * DEG, i = I * DEG;
  const u = x * Math.cos(p) - y * Math.sin(p), v = x * Math.sin(p) + y * Math.cos(p);
  return [u * Math.cos(n) - v * Math.sin(n) * Math.cos(i), u * Math.sin(n) + v * Math.cos(n) * Math.cos(i), v * Math.sin(i)];
}
function planets(T, lst) {
  const earth = helio(ORBITS.Earth, T), ob = 23.43928 * DEG;
  return Object.keys(PLANET_MAG).map(name => {
    const h = helio(ORBITS[name], T), g = lin(h, 1, earth, -1), r = len(h), d = len(g);
    const y = g[1] * Math.cos(ob) - g[2] * Math.sin(ob), z = g[1] * Math.sin(ob) + g[2] * Math.cos(ob);
    const ra = (Math.atan2(y, g[0]) / DEG + 360) % 360, dec = Math.asin(z / d) / DEG;
    const i = Math.acos(clamp(dot(h, g) / r / d, -1, 1)) / DEG;
    return { name, ra, dec, mag: PLANET_MAG[name](i) + 5 * Math.log10(r * d), d: eqToDir(ra, dec, lst) };
  });
}
const PLANET_TINT = { Mercury: 'w', Venus: 'w', Mars: 'o', Jupiter: 'w', Saturn: 'y' };
// Names by right ascension as listed in STARS; lines join the same entries
const STAR_NAMES = { 6.752: 'Sirius', 14.261: 'Arcturus', 18.616: 'Vega', 5.278: 'Capella', 5.242: 'Rigel', 7.655: 'Procyon', 5.919: 'Betelgeuse', 19.846: 'Altair', 4.599: 'Aldebaran',
  13.42: 'Spica', 16.49: 'Antares', 7.755: 'Pollux', 22.961: 'Fomalhaut', 20.69: 'Deneb', 10.139: 'Regulus', 7.577: 'Castor', 2.53: 'Polaris', 3.747: 'Pleiades', 3.405: 'Mirfak', 3.136: 'Algol', 0.675: 'Schedar' };
const STAR_LINES = ['5.919 5.419 5.533 5.242', '5.919 5.679 5.796 5.242', '5.533 5.604 5.679', '11.062 11.031 11.897 12.257 11.062', '12.257 12.9 13.399 13.792', '0.153 0.675 0.945 1.43 1.906',
  '20.69 20.37 19.512', '19.749 20.37 20.77', '10.139 10.122 10.333 11.235 11.818 10.139', '7.577 6.732 6.383', '7.755 7.335 7.068 6.629', '7.577 7.755', '23.063 0.14 0.22 23.079 23.063',
  '5.278 5.992 5.995 5.438 4.95 5.278', '5.627 4.599 4.33 4.382 4.477', '6.752 7.14 6.977', '7.14 7.402', '6.752 6.378', '18.616 18.835 18.982', '0.14 1.162 2.065', '3.405 3.136', '7.655 7.452']
  .map(l => l.split(' ').map(ra => STARS.findIndex(s => s.ra === +ra)));

// ---------------------------------------------------------------------------
// WebGL. Everything is drawn in linear light into a 16-bit float buffer, then
// tone-mapped once. The pictures were made with the same tone curve
// (tone() in tower/pack.py), so undoing it here gives back their light.
// ---------------------------------------------------------------------------
const canvas = document.getElementById('sky');
const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
if (!gl) document.getElementById('nogl').hidden = false;

// The sky behind the pictures. Evening: horizon colours measured from the haze
// in the dusk picture, the rest shaped like a scattering model for a sun 4 deg
// up. Night: the sky the night picture was lit with (world() in
// tower/blender_render.py), but much darker (NIGHT_SKY; the land gets NIGHT_LAND), and
// darker still overhead so that stars show. Day: fitted to the
// rendered day sky (tower/pack.py brightness), mostly within 10%.
const NIGHT_SKY = 0.040, NIGHT_LAND = 0.26;   // the pictures themselves stay brighter: darker 8-bit ones would show bands
const GLSL_SKY = `
uniform vec3 uSun, uMoon, uHazeLight; uniform float uNight, uGlow, uMoonK, uDay;
vec3 daySky(vec3 d){
  float e=degrees(asin(clamp(d.z,0.,1.))), g=degrees(acos(clamp(dot(normalize(vec3(d.xy,max(d.z,0.))),uSun),-1.,1.)));
  vec3 c=vec3(.965,.979,.859)/(1.+pow(vec3(e)/vec3(4.955,8.983,17.045),vec3(1.471,1.620,2.019)))+vec3(.038,.088,.215);
  return c*(1.+vec3(5.015,2.005,.632)*exp(-g/vec3(5.045,4.102,2.856))+vec3(3.31,2.333,1.645)*exp(-g/vec3(19.98,21.94,24.17)));
}
vec3 duskSky(vec3 d){
  float e=degrees(asin(clamp(d.z,0.,1.)));
  vec2 h=normalize(d.xy+1e-6), sh=normalize(uSun.xy+1e-6);
  float g=degrees(acos(clamp(dot(normalize(vec3(d.xy,max(d.z,0.))),uSun),-1.,1.)));
  vec3 hor=vec3(.62,.63,.60)+vec3(.62,.46,.08)*pow(max(-dot(h,sh),0.),1.6);
  vec3 c=hor/(1.+pow(vec3(e)/vec3(15.,21.,46.),vec3(1.5)));
  c+=vec3(.02,.09,.32)*(1.-exp(-e/12.))*exp(-e/55.);
  c+=vec3(4.2,2.4,.55)*exp(-g/5.)+vec3(1.45,1.05,.42)*exp(-g/20.);
  return c;
}
vec3 nightSky(vec3 d){
  float low=exp(-5.*max(d.z,0.)), side=.6+.4*dot(d.xy,vec2(-.9962,-.0872));
  return mix(vec3(.10,.15,.28),vec3(.62,.46,.33),low*side)*${NIGHT_SKY}*vec3(.80,.92,1.15)*mix(.42,1.,low);
}
vec3 skyColor(vec3 d){
  if(uDay>.5) return daySky(d);
  vec3 c=exp(mix(log(duskSky(d)),log(nightSky(d)),uNight));
  float toSun=.5+.5*dot(normalize(d.xy+1e-6),normalize(uSun.xy+1e-6)), e=max(d.z,0.);
  c+=uGlow*(vec3(.42,.17,.05)*pow(toSun,5.)*exp(-e*9.)+vec3(.02,.035,.08)*exp(-e*2.));
  c+=uMoonK*uNight*vec3(.0070,.0105,.0170)*(.35+1.9*pow(max(dot(d,uMoon),0.),24.));
  return c;
}
vec3 hazeColor(vec3 d){ return skyColor(d)*mix(uHazeLight,vec3(1.),smoothstep(-.005,.03,d.z)); }`;

// The pictures. openAt() is the one place that decides whether something at
// direction d, r metres away, is in front of the landscape: 0 hidden, 1 clear.
const GLSL_LAND = `
precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2DArray uDusk, uDark; uniform sampler2D uDist;
uniform vec4 uPic; uniform vec3 uTile; uniform vec2 uDistSize; uniform float uLeft, uPicMix, uLand;
vec2 picturePx(vec3 d){
  float az=degrees(atan(d.x,d.y)), el=degrees(asin(clamp(d.z,-1.,1.)));
  return vec2(fract((az-uLeft)/360.)*uPic.x,(uPic.z-el)/(uPic.z-uPic.w)*uPic.y);
}
vec4 toned(vec2 p,float lod){
  if(p.y<0.) return vec4(0.);
  float k=min(floor(p.x/uTile.y),uTile.x-1.);
  vec3 c=vec3((p.x-k*uTile.y+uTile.z)/(uTile.y+2.*uTile.z),min(p.y,uPic.y-.5)/uPic.y,k);
  return mix(textureLod(uDusk,c,lod),textureLod(uDark,c,lod),uPicMix);
}
vec4 land(vec2 p,float lod){
  vec4 t=toned(p,lod); if(t.a<.004) return vec4(0.);
  vec3 v=min(t.rgb/t.a,.998);
  v=mix(v/12.92,pow((v+.055)/1.055,vec3(2.4)),step(.04045,v));
  return vec4(-log(1.-v)*t.a,t.a);
}
vec4 distTexel(vec2 i){ return texelFetch(uDist,ivec2(int(mod(i.x,uDistSize.x)),int(clamp(i.y,0.,uDistSize.y-1.))),0); }
float metres(vec4 t){ float v=floor(t.r*255.+.5)*256.+floor(t.g*255.+.5); return v<.5?0.:pow(200000.,(v-1.)/65534.); }
float openAt(vec3 d,float r){
  if(uLand<.5) return step(0.,d.z);
  vec2 p=picturePx(d); float a=toned(p,0.).a; if(a<.004||p.y>=uPic.y) return 1.;
  // Four distance pixels, blended. Those showing sky don't count: the picture's own edge is sharper.
  vec2 q=(p-.5)/(uPic.xy/uDistSize), i=floor(q), f=q-i; float sum=0., free=0., need=r*.985-12.;
  for(int k=0;k<4;k++){ vec2 o=vec2(k&1,k>>1), b=mix(1.-f,f,o); float m=metres(distTexel(i+o)), w=b.x*b.y*step(.5,m); sum+=w; free+=w*step(need,m); }
  if(sum<.001){ float m=metres(distTexel(i+vec2(0.,2.))); sum=1.; free=m<.5?1.:step(need,m); }
  return 1.-a*(1.-free/sum);
}
float waterAt(vec2 p){
  vec2 q=(p-.5)/(uPic.xy/uDistSize), i=floor(q), f=q-i; float s=0.;
  for(int k=0;k<4;k++){ vec2 o=vec2(k&1,k>>1), b=mix(1.-f,f,o); s+=b.x*b.y*distTexel(i+o).b; }
  return s;
}`;
const GLSL_NOISE = `
float h3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
const GLSL_VIEW = 'uniform vec3 uF,uR,uU; uniform vec2 uTan;';
const QUAD_VS = `#version 300 es
in vec2 aPos; out vec2 vP; void main(){ vP=aPos; gl_Position=vec4(aPos,0.,1.); }`;

const SHADERS = {
  sky: [QUAD_VS, `#version 300 es
precision highp float; in vec2 vP; out vec4 o;
uniform vec3 uGalN,uGalC,uRealSun; ${GLSL_VIEW} ${GLSL_SKY} ${GLSL_NOISE}
vec3 milkyWay(vec3 d){
  float k=uNight*uNight*(1.-.75*uMoonK)*.8*smoothstep(.03,.5,d.z);
  float b=dot(d,uGalN), l=dot(d,uGalC);
  if(k<.02||abs(b)>.5) return vec3(0.);
  vec3 g=vec3(l,dot(d,cross(uGalN,uGalC)),b);
  float n=vn(g*7.+40.)*.5+vn(g*17.+40.)*.3+vn(g*41.+40.)*.2;
  float band=exp(-b*b/(.022+.02*max(l,0.)))*(.55+.75*smoothstep(-.6,1.,l));
  float dust=smoothstep(.42,.66,vn(g*vec3(6.,6.,14.)+9.)*.6+n*.4)*exp(-b*b/.006);
  return vec3(.0060,.0064,.0082)*k*band*(.35+1.2*n)*(1.-.7*dust);
}
void main(){
  vec3 d=normalize(uF+uR*vP.x*uTan.x+uU*vP.y*uTan.y);
  vec3 c=skyColor(d)+milkyWay(d);
  float sd=degrees(acos(clamp(dot(d,uSun),-1.,1.)));
  c+=(1.-uNight)*mix(vec3(1.),vec3(1.,1.5,3.),uDay)*(vec3(60.,36.,15.)*smoothstep(.29,.25,sd)+vec3(5.,3.,1.1)*exp(-sd/.8));
  float md=degrees(acos(clamp(dot(d,uMoon),-1.,1.)));
  if(md<.32 && uMoonK>0.){
    vec3 mx=normalize(cross(uMoon,vec3(0.,0.,1.))), my=cross(mx,uMoon);
    vec2 q=vec2(dot(d,mx),dot(d,my))/sin(radians(.262));
    float rr=dot(q,q);
    vec3 n=normalize(q.x*mx+q.y*my-uMoon*sqrt(max(1.-rr,0.)));
    float lit=smoothstep(-.03,.25,dot(n,uRealSun));
    c=mix(c,vec3(1.5,1.42,1.25)*lit+c*.9,smoothstep(1.08,.94,rr));
  }
  o=vec4(c,1.);
}`],
  // The landscape. On water the picture gives way to the live sky, mirrored by ripples.
  land: [QUAD_VS, `#version 300 es
precision highp float; in vec2 vP; out vec4 o; uniform float uTime, uAirK, uWaves, uTown; uniform sampler2D uStreet;
${GLSL_VIEW} ${GLSL_SKY} ${GLSL_LAND} ${GLSL_NOISE}
void main(){
  vec3 d=normalize(uF+uR*vP.x*uTan.x+uU*vP.y*uTan.y);
  float lod=log2(max(length(dFdx(d)),length(dFdy(d)))*uPic.x/6.28318);
  vec2 p=picturePx(d); vec4 t=land(p,lod); if(t.a<.002) discard;
  // Night: darker, and with less colour, as the eye sees it. Then the light that street lamps throw on their surroundings
  vec3 lit=t.rgb; t.rgb=mix(lit,mix(vec3(dot(lit,vec3(.25,.6,.15))),lit,.45)*vec3(.86,.97,1.18)*${NIGHT_LAND.toFixed(2)},uNight);
  if(uTown>0.) t.rgb+=uTown*texture(uStreet,p/uPic.xy).r*(lit*vec3(.50,.33,.19)+vec3(.007,.0042,.002)*t.a);
  float w=d.z<-.005?smoothstep(.02,.45,waterAt(p)):0.;   // reaches over the shore pixels, where the picture's own, brighter water would show
  if(w>.01){
    float down=-d.z, dist=(${TOWER.eye.toFixed(1)}-(d.x>0.?${LAKES.greifensee}:${LAKES.zurich}))/down; vec2 at=d.xy*dist;
    float n=.5, fine=.5;                                            // calm lake, unless the waves are on
    if(uWaves>.5){
      n=vn(vec3(at*vec2(.011,.007),uTime*.11))*.55+vn(vec3(at*vec2(.031,.023)+7.,uTime*.23))*.45;
      fine=vn(vec3(at*vec2(.09,.07),uTime*.6));
    }
    float up=down+.07+.20*(n-.35)+.05*(fine-.5);                    // where a ripple of that slope looks
    vec3 r=normalize(vec3(normalize(d.xy)*cos(up),sin(max(up,.01))));
    float F=.02+.98*pow(1.-clamp(down+.05+.06*n,0.,1.),5.);
    vec3 c=skyColor(r)*F+vec3(.010,.022,.026)*skyColor(vec3(0.,0.,1.))*3.;
    vec2 mh=normalize(uMoon.xy+1e-6); float off=degrees(acos(clamp(dot(normalize(d.xy),mh),-1.,1.)));
    c+=uMoonK*uNight*vec3(.34,.32,.27)*exp(-off*off/9.)*smoothstep(.45,.8,fine*.6+n*.5)*step(0.,uMoon.z);
    float T=exp(-dist*uAirK); c=c*T+hazeColor(d)*(1.-T);
    t.rgb=mix(t.rgb,c*t.a,w*.85);
  }
  o=t;
}`],
  // Lights on the ground, from their own buffer, filled once. iSeed tells them apart: 0-1 a street lamp, a small
  // point; 1-9 a lit window, when zoomed in as wide as
  // its wall is turned (whole part, in eighths); negative the warning light, a plain flashing point.
  lamps: [`#version 300 es
in vec4 iAt; in vec4 iCol; in float iSeed;
${GLSL_VIEW} ${GLSL_LAND} uniform vec2 uRes; uniform float uPx,uGain,uAirK,uOn,uTime; flat out vec3 vC; flat out float vKind,vWide;
void main(){
  float z=dot(iAt.xyz,uF), lit=smoothstep(0.,.1,uOn*1.1-fract(max(iSeed,0.))), size=3.*uPx, E=iCol.a*exp(-iAt.w*uAirK)*uGain*1e6; vKind=0.; vWide=1.;
  if(iSeed<0.){ lit*=smoothstep(-.3,.3,sin(uTime*6.28318/2.5)); vC=iCol.rgb*.62*pow(E*lit,.42); }   // 24 slow flashes a minute
  else if(iSeed<1.){ vKind=1.; float b=.20*pow(E*lit,.62); b/=1.+b*.3; size=max((2.5+.8*b)*uPx,3.); vC=iCol.rgb*iCol.rgb*b*1.3; }
  else {
    // Not on trees: the picture is green there
    vec2 p=picturePx(iAt.xyz); float k=floor(p.x/uTile.y);
    vec4 t=textureLod(uDark,vec3((p.x-k*uTile.y+uTile.z)/(uTile.y+2.*uTile.z),p.y/uPic.y,k),1.); if(t.g>max(t.r,t.b)*1.03||t.a<.5) lit=0.;
    float tall=1.5/iAt.w/uTan.y*uRes.y*.5; size=max(tall,2.4*uPx); vKind=tall>4.*uPx?2.:1.; vWide=.75*floor(iSeed)/8.;   // 1.5 m high
    float b=.10*pow(E*lit,.5); vC=iCol.rgb*iCol.rgb*b/(1.+b*.9);
  }
  gl_PointSize=min(size,40.); gl_Position=z<.05||lit<=0.?vec4(2.,2.,2.,1.):vec4(vec2(dot(iAt.xyz,uR),dot(iAt.xyz,uU))/z/uTan,0.,1.);
}`, `#version 300 es
precision highp float; flat in vec3 vC; flat in float vKind,vWide; out vec4 o;
void main(){
  vec2 q=gl_PointCoord*2.-1.; float r=dot(q,q);
  o=vec4(vC*(vKind>1.5?step(abs(q.x),vWide):max(1.-r,0.)*(vKind>.5?exp(-r*3.):1.)),1.);
}`],
  // Their reflections: a column of glints down the lake, strongest where a flat
  // surface would mirror the lamp, weaker the more a ripple has to tilt.
  glints: [`#version 300 es
in vec2 aPos; in vec4 iAt; in vec4 iCol; in vec3 iPar;
${GLSL_VIEW} uniform vec2 uRes; uniform float uPx,uGain,uAirK,uOn,uWaves;
out float vX; flat out vec3 vC; flat out vec4 vPar;
void main(){
  gl_Position=vec4(2.,2.,2.,1.); vX=0.; vC=vec3(0.); vPar=vec4(0.);
  float lit=smoothstep(0.,.1,uOn*1.1-iPar.z); if(lit<=0.) return;
  float el=mix(radians(-4.8),iAt.z,aPos.y*.5+.5);
  if(uWaves<.5) el=min(-(iPar.x+iPar.y)/iAt.w+aPos.y*.008,iAt.z);    // calm lake: only around the mirrored lamp
  vec3 d=vec3(iAt.xy*cos(el),sin(el));
  float z=dot(d,uF); if(z<.05) return;
  float w=mix(3.4,2.2,aPos.y*.5+.5)*uPx, amp=.13*pow(iCol.a*exp(-iAt.w*uAirK)*lit*uGain*1e6,.55); amp/=1.+amp*.6;
  gl_Position=vec4(vec2(dot(d,uR),dot(d,uU))/z/uTan+vec2(aPos.x*w*2.4*2./uRes.x,0.),0.,1.);
  vX=aPos.x*2.4; vC=iCol.rgb*amp; vPar=vec4(iAt.w,iPar.xy,iPar.z);
}`, `#version 300 es
precision highp float; in float vX; flat in vec3 vC; flat in vec4 vPar; out vec4 o; uniform vec2 uRes; uniform float uTime,uWaves;
${GLSL_VIEW} ${GLSL_LAND} ${GLSL_NOISE}
void main(){
  vec2 s=gl_FragCoord.xy/uRes*2.-1.; vec3 d=normalize(uF+uR*s.x*uTan.x+uU*s.y*uTan.y);
  float w=d.z<-.005?smoothstep(.25,.75,waterAt(picturePx(d))):0.; if(w<.02) discard;
  float t1=-d.z, r1=vPar.y/t1, r2=vPar.x-r1; if(r2<15.) discard;
  float tilt=(t1-vPar.z/r2)*.5, k=exp(-tilt*tilt/(uWaves>.5?.00125:.000004));
  float n=uWaves>.5?vn(vec3(d.xy*r1*vec2(.05,.05),uTime*1.1+vPar.w*40.)):.55;
  o=vec4(vC*w*k*.17*exp(-vX*vX)*smoothstep(.25,.8,n)*1.6,1.);
}`],
  // A point of light as the eye sees it: core, soft corona, fine needles, and scatter in haze.
  // iPar.z is its distance in metres; 0 means it is never behind the landscape.
  light: [`#version 300 es
in vec2 aPos; in vec3 iPos; in vec3 iCol; in vec3 iPar; uniform vec2 uRes; ${GLSL_VIEW} ${GLSL_LAND}
out vec2 vP; flat out vec3 vC; flat out vec2 vPar; flat out float vR;
void main(){
  float k=iPar.z>0.?openAt(normalize(uF+uR*iPos.x*uTan.x+uU*iPos.y*uTan.y),iPar.z):1.;
  vP=aPos*iPos.z; vR=iPos.z; vC=iCol*k; vPar=iPar.xy;
  gl_Position=k<.004?vec4(2.,2.,2.,1.):vec4(iPos.xy+aPos*iPos.z*2./uRes,0.,1.); }`, `#version 300 es
precision highp float; in vec2 vP; flat in vec3 vC; flat in vec2 vPar; flat in float vR; out vec4 o; uniform float uPx;
void main(){
  float r=length(vP)/uPx, a=atan(vP.y,vP.x);
  float core=exp(-r*r/2.3);
  float n=sin(a*5.+vPar.y)*sin(a*13.+vPar.y*2.3)+.6*sin(a*31.+vPar.y*4.1)*sin(a*17.);
  float needles=pow(max(n,0.),2.)*2.2*smoothstep(2.5,16.,r)*vPar.x;
  float corona=.042/pow(1.+r*r/7.,1.28);
  float scatter=.00055*exp(-r/46.);
  float edge=1.-smoothstep(.3,1.,length(vP)/vR);
  o=vec4(vC*(core+corona*(1.+needles)+scatter*(vPar.x+.2))*edge,1.);
}`],
  // Landing-light beam catching haze
  beam: [`#version 300 es
in vec4 aPos; in vec4 aCol; out vec2 vP; out vec4 vC; void main(){ vP=aPos.zw; vC=aCol; gl_Position=vec4(aPos.xy,0.,1.); }`, `#version 300 es
precision highp float; in vec2 vP; in vec4 vC; out vec4 o; uniform vec2 uRes; ${GLSL_VIEW} ${GLSL_LAND}
void main(){ float w=max(.04,vP.x); float s=vP.y/w; vec2 q=gl_FragCoord.xy/uRes*2.-1.;
  float k=openAt(normalize(uF+uR*q.x*uTan.x+uU*q.y*uTan.y),vC.a);
  o=vec4(vC.rgb*k*exp(-s*s*3.)*pow(1.-vP.x,2.)*min(1./(vP.x*5.+.12),4.)*smoothstep(0.,.05,vP.x),1.); }`],
  mesh: [`#version 300 es
in vec3 aP; in vec3 aN; in vec3 aUv;
uniform vec3 uPos,uBF,uBR,uBU; uniform vec2 uNF; ${GLSL_VIEW}
out vec3 vB,vN,vW,vE; out vec3 vUv;
void main(){
  vec3 w=uPos+uBF*aP.x+uBR*aP.y+uBU*aP.z; vB=aP; vN=aN; vUv=aUv; vW=w; vE=vec3(dot(w,uBF),dot(w,uBR),dot(w,uBU));
  float z=dot(w,uF);
  gl_Position=vec4(dot(w,uR)/uTan.x,dot(w,uU)/uTan.y,(z*(uNF.y+uNF.x)-2.*uNF.x*uNF.y)/(uNF.y-uNF.x),z);
}`, `#version 300 es
precision highp float; in vec3 vB,vN,vW,vE,vUv; out vec4 o;
uniform vec3 uUpB,uMoonB,uSunB,uFin,uCabin; uniform vec3 uLP[8]; uniform vec3 uLC[8];
uniform float uT,uFade,uSunK,uLogo,uRad,uSwiss,uModel; uniform vec3 uWin; ${GLSL_SKY} ${GLSL_LAND}
void main(){
  float open=openAt(normalize(vW),length(vW)); if(open<.004) discard;
  vec3 n=normalize(vN); int part=int(vUv.z+.5);
  // Some faces of the models point inwards: light the side that is seen
  if(uModel>.5){ vec3 g=cross(dFdx(vB),dFdy(vB)); if(dot(g,vE)>0.) g=-g; if(dot(n,g)<0.) n=-n; }
  vec3 alb=part==0?vec3(.74):part==1?vec3(.42,.44,.46):part==2?uFin:part==3?vec3(.5):vec3(.02);
  if(part==2 && uSwiss>1.5){ // UAE flag as on Emirates tails: red along the leading edge, then green, white, black
    float u=(.365-.86*vUv.y-vUv.x)/max(.70-.66*vUv.y,.1), y=vUv.y+.045*sin(u*7.5-.6), w=fwidth(vUv.y)+.002;
    alb=mix(vec3(.012),vec3(.8),smoothstep(-w,w,y+.21)); alb=mix(alb,vec3(.0,.20,.07),smoothstep(-w,w,y-.12));
    alb=mix(vec3(.60,.008,.015),alb,smoothstep(-w,w,u-.30-.05*sin(vUv.y*8.)));
  } else if(part==2 && uSwiss>.5){ vec2 q=abs(vUv.xy); float w=fwidth(vUv.y)*.8+.002; float a1=max(q.x-.088,q.y-.27), a2=max(q.x-.27,q.y-.088); alb=mix(alb,vec3(.85),1.-smoothstep(-w,w,min(a1,a2))); }
  float up=dot(n,uUpB)*.5+.5;
  // Light from the sky above and the land below, as bright as in the pictures; then the low sun and the moon
  vec3 e=exp(mix(log(mix(vec3(.13,.14,.10),vec3(.30,.40,.60),up)),log(mix(vec3(.026,.024,.020),vec3(.026,.034,.050),up)*${NIGHT_LAND.toFixed(2)}),uNight));
  e=mix(e,mix(vec3(.25,.30,.15),vec3(.35,.50,.75),up),uDay);
  e+=uSunK*mix(vec3(1.9,1.15,.52),vec3(1.9,1.75,1.5),uDay)*max(dot(n,uSunB),0.);
  e+=uMoonK*uNight*vec3(.015,.017,.021)*max(dot(n,uMoonB),0.);
  // The aircraft's own lamps on its skin
  for(int i=0;i<8;i++){ vec3 L=uLP[i]-vB; float d2=dot(L,L)+.4; e+=uLC[i]*(max(dot(n,L*inversesqrt(d2)),0.)+.04)/d2; }
  vec3 c=alb*e;
  if(part==2) c+=alb*uLogo*(.35+.65*(1.-smoothstep(-.5,.6,vUv.y)));
  if(part==6) c+=uCabin*mix(.12,1.,step(.27,fract(sin(floor(vUv.x/.533)*12.9898+sign(vB.y)*37.7)*43758.5453)));   // windows of the model itself
  if(part==0){
    // Cabin windows: one per frame pitch, some blinds down
    float cover=0.;
    for(int k=0;k<2;k++){
      float zc=k==0?uWin.y:uWin.z; if(zc<-5.) continue;
      const float SP=.533;
      float id=floor(vUv.x/SP), wx=abs(fract(vUv.x/SP)-.5)*SP, wz=abs(vB.z-zc);
      vec2 aa=vec2(fwidth(vUv.x),fwidth(vB.z))*.7+.004;
      float mx=mix(smoothstep(.125+aa.x,.125-aa.x,wx),.46,smoothstep(.22,.6,aa.x));
      float mz=smoothstep(.18+aa.y,.18-aa.y,wz)*min(1.,.36/(aa.y+.18));
      float rnd=fract(sin(id*12.9898+sign(vB.y)*37.7+float(k)*7.)*43758.5453);
      float door=smoothstep(.0,.01,abs(fract(vUv.x/17.)-.5)-.035);
      cover+=mx*mz*mix(mix(.12,1.,step(.27,rnd)),.76,smoothstep(.22,.6,aa.x))*door;
    }
    cover*=smoothstep(.10,.115,vUv.y)*smoothstep(.80,.785,vUv.y)*step(uRad*.55,abs(vB.y));
    c+=uCabin*cover;
  }
  // The pictures already contain their haze, so only the aircraft needs it here
  c=c*uT+hazeColor(normalize(vW))*(1.-uT);
  float k=uFade*open*(part==5?.2:1.);   // 5: a turning rotor
  o=vec4(c*k,k);
}`],
  copy: [`#version 300 es
in vec2 aPos; out vec2 vT; void main(){ vT=aPos*.5+.5; gl_Position=vec4(aPos,0.,1.); }`, `#version 300 es
precision highp float; in vec2 vT; out vec4 o; uniform sampler2D uTex; void main(){ o=texture(uTex,vT); }`],
  post: [`#version 300 es
in vec2 aPos; out vec2 vT; void main(){ vT=aPos*.5+.5; gl_Position=vec4(aPos,0.,1.); }`, `#version 300 es
precision highp float; in vec2 vT; out vec4 o; uniform sampler2D uTex; uniform float uSeed;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031+uSeed); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
void main(){
  vec3 c=1.-exp(-texture(uTex,vT).rgb);
  c=mix(12.92*c,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
  o=vec4(c+(h(gl_FragCoord.xy)+h(gl_FragCoord.yx+71.)-1.)/255.,1.);
}`],
};

const prog = {};
function buildProgram(name) {
  const p = gl.createProgram();
  SHADERS[name].forEach((src, i) => {
    const s = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(name + ': ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const nm = gl.getActiveUniform(p, i).name; u[nm.replace('[0]', '')] = gl.getUniformLocation(p, nm);
  }
  const a = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES); i++) {
    const nm = gl.getActiveAttrib(p, i).name; a[nm] = gl.getAttribLocation(p, nm);
  }
  prog[name] = { p, u, a };
}

let quadBuf, lightBuf, beamBuf, vao = {}, target = null, floatOK = false, meshCache = {};
const LIGHT_MAX = 2200, LIGHT_STRIDE = 9;
const lightData = new Float32Array(LIGHT_MAX * LIGHT_STRIDE);
let lightN = 0, beamVerts = [];

function initGL() {
  floatOK = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
  meshCache = {}; for (const m of Object.values(models)) m.va = null; target = null; vao = {}; expo.fb = expo.tex = null;
  Object.keys(SHADERS).forEach(buildProgram);
  quadBuf = gl.createBuffer(); lightBuf = gl.createBuffer(); beamBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  for (const name of ['sky', 'land', 'copy', 'post']) {
    vao[name] = gl.createVertexArray(); gl.bindVertexArray(vao[name]);
    gl.enableVertexAttribArray(prog[name].a.aPos); gl.vertexAttribPointer(prog[name].a.aPos, 2, gl.FLOAT, false, 0, 0);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuf); gl.bufferData(gl.ARRAY_BUFFER, lightData.byteLength, gl.DYNAMIC_DRAW);
  vao.light = instanced('light', lightBuf, [['iPos', 3], ['iCol', 3], ['iPar', 3]]);
  const ba = prog.beam.a;
  vao.beam = gl.createVertexArray(); gl.bindVertexArray(vao.beam); gl.bindBuffer(gl.ARRAY_BUFFER, beamBuf);
  gl.enableVertexAttribArray(ba.aPos); gl.vertexAttribPointer(ba.aPos, 4, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(ba.aCol); gl.vertexAttribPointer(ba.aCol, 4, gl.FLOAT, false, 32, 16);
  gl.bindVertexArray(null);
  emptyLand();
}
// One quad per record of `buf`, or with each = 0 one point; the fields lie one after the other as floats
function instanced(name, buf, fields, each = 1) {
  const a = prog[name].a, va = gl.createVertexArray(), stride = fields.reduce((s, f) => s + f[1] * 4, 0);
  gl.bindVertexArray(va);
  if (each) { gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf); gl.enableVertexAttribArray(a.aPos); gl.vertexAttribPointer(a.aPos, 2, gl.FLOAT, false, 0, 0); }
  gl.bindBuffer(gl.ARRAY_BUFFER, buf); let off = 0;
  for (const [k, n] of fields) { gl.enableVertexAttribArray(a[k]); gl.vertexAttribPointer(a[k], n, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(a[k], each); off += n * 4; }
  gl.bindVertexArray(null); return va;
}

// ---------------------------------------------------------------------------
// The landscape: pictures, distances and lamps, as listed in manifest.json.
// Every size and name comes from there; the final render is four times as wide.
// ---------------------------------------------------------------------------
const GUTTER = 8;               // each tile carries a strip of its neighbours, so filtering leaves no seams
const land = { state: 'loading', pic: null, day: null, dusk: null, dark: null, has: {}, dist: null, far: null, water: null, dw: 0, dh: 0, skyline: null, lamps: null, glints: null, street: null };

function emptyLand() {
  Object.assign(land, { state: 'loading', day: null, has: {}, far: null, skyline: null, lamps: null, glints: null, runways: {} });
  const blank = new Uint8Array(4);
  for (const k of ['dusk', 'dark']) { land[k] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, land[k]); gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, blank); }
  for (const k of ['dist', 'street']) { land[k] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, land[k]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, blank); }
}
async function asset(name, as, cache = 'default') {
  const res = await fetch(SOURCES.assets + name, { cache });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res[as]();
}
async function loadTiles(which, names, pic) {
  const { tile_width: w, height: h } = pic, n = names.length, opt = { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' };
  const tex = gl.createTexture(), put = (img, x, layer, width) => { gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x, 0, layer, width, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, img); };
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1 + Math.log2(GUTTER), gl.RGBA8, w + 2 * GUTTER, h, n);
  await Promise.all(names.map(async (name, i) => {
    const img = await createImageBitmap(await asset(name, 'blob'), opt);
    if (img.width !== w || img.height !== h) throw new Error(`${name} is ${img.width} x ${img.height}, the manifest says ${w} x ${h}`);
    const [left, right] = await Promise.all([createImageBitmap(img, 0, 0, GUTTER, h, opt), createImageBitmap(img, w - GUTTER, 0, GUTTER, h, opt)]);
    put(img, GUTTER, i, w); put(left, GUTTER + w, (i + n - 1) % n, GUTTER); put(right, 0, (i + 1) % n, GUTTER);
    for (const b of [img, left, right]) b.close();
  }));
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE);
  gl.deleteTexture(land[which]); land[which] = tex; land.has[which] = true;
}
async function loadDistance(d, pic) {
  const img = await createImageBitmap(await asset(d.file, 'blob'), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  if (img.width !== d.width || img.height !== d.height) throw new Error(`${d.file} is ${img.width} x ${img.height}, the manifest says ${d.width} x ${d.height}`);
  gl.deleteTexture(land.dist); land.dist = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, land.dist);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img); img.close();
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  // The same values for labels, captions and lamps, read back from the graphics card
  const w = d.width, h = d.height, raw = new Uint8Array(w * h * 4), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, land.dist, 0);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.deleteFramebuffer(fb);
  const far = new Float32Array(w * h), water = new Uint8Array(w * h), skyline = new Float32Array(w).fill(pic.bottom_deg);
  for (let i = 0; i < far.length; i++) { const v = raw[i * 4] * 256 + raw[i * 4 + 1]; far[i] = v ? Math.pow(200000, (v - 1) / 65534) : 0; water[i] = raw[i * 4 + 2] > 127 ? 1 : 0; }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (far[y * w + x]) { skyline[x] = pic.top_deg - (y * pic.height / h) / pic.height * (pic.top_deg - pic.bottom_deg); break; }
  Object.assign(land, { far, water, dw: w, dh: h, skyline });
}
// Where a direction falls in the distance image, or -1 above or below it.
// Its values belong to the upper left picture pixel of each block.
function distIndex(az, el) {
  const p = land.pic, W = p.width, H = p.height;
  const x = ((az - p.left_edge_azimuth_deg) / 360 % 1 + 1) % 1 * W, y = (p.top_deg - el) / (p.top_deg - p.bottom_deg) * H;
  if (y < 0 || y >= H) return -1;
  return clamp(Math.round((y - 0.5) / (H / land.dh)), 0, land.dh - 1) * land.dw + Math.round((x - 0.5) / (W / land.dw) + land.dw) % land.dw;
}
// Is a point in front of the landscape? Same rule as openAt() in the shaders.
function inFront(P) {
  if (!land.far) return P[2] > 0;
  const i = distIndex(azOf(P), elOf(P)), d = i < 0 ? 0 : land.far[i];
  return !d || d > len(P) * 0.985 - 12;
}
const skylineAt = az => land.skyline ? land.skyline[Math.floor((((az - land.pic.left_edge_azimuth_deg) / 360 % 1 + 1) % 1) * land.dw) % land.dw] : 0;

// Colours vary a little; the list only knows old yellow lamps and LED
const lampColor = (kelvin, x) => kelvin < 2600 ? [1, mix(0.46, 0.6, x), mix(0.13, 0.26, x)] : x < 0.55 ? [1, 0.74, 0.45] : x < 0.85 ? [1, 0.86, 0.66] : [0.88, 0.95, 1];
const windowColor = x => x < 0.7 ? [1, 0.68, 0.36] : x < 0.96 ? [1, 0.84, 0.6] : [0.62, 0.78, 1];
async function loadLamps(name) {
  const list = (await asset(name, 'json')).lamps, rnd = rng(8600), out = [], glints = [];
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const at = ([az, el, d]) => azEl(az, el).map(v => v * d);
  list.forEach((lamp, i) => {
    let P = at(lamp); const [, , , cd, kelvin, real] = lamp, next = list[i + 1];
    if (!real) {
      // Invented lamps stand evenly along their road, one after the other in the list: leave some out, slide the others
      if (rnd() < 0.15) return;
      const Q = next && !next[5] && at(next);
      if (Q && len(lin(Q, 1, P, -1)) < 70) { const M = lin(P, 1, lin(Q, 1, P, -1), rnd() * 0.8), j = distIndex(azOf(M), elOf(M)); if (j >= 0 && !land.water[j] && inFront(M)) P = M; }
    }
    const d = len(P), az = azOf(P), el = elOf(P), seed = rnd(), c = lampColor(kelvin, rnd());
    // The list gives what a lamp sends downwards; towards a viewer far off at the side it is much less,
    // and very different from lamp to lamp: shades, trees and walls are in the way
    const lux = cd * LAMP_SIDEWAYS / (d * d) * clamp(Math.exp(1.15 * gauss() - 0.5), 0.03, 9);
    out.push(...azEl(az, el), d, ...c, lux, seed);
    const g = glintOf(az, el, d); if (g) glints.push({ rank: lux / (g.above + 12), v: [Math.sin(az * DEG), Math.cos(az * DEG), g.top * DEG, d, ...c, lux, g.eye, g.above, seed] });
  });
  const m = TV_MAST, windows = litWindows(streetLight(out));
  const all = new Float32Array(out.length + windows.length + 9);
  all.set(out); all.set(windows, out.length); all.set([...azEl(m.az, m.el), m.d, ...RED, m.cd / (m.d * m.d), -0.001], all.length - 9);
  const upload = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
  land.lamps = { va: instanced('lamps', upload(all), [['iAt', 4], ['iCol', 4], ['iSeed', 1]], 0), n: all.length / 9, windows: windows.length / 9 };
  for (const [name, r] of Object.entries(RUNWAYS)) { const v = new Float32Array(runwayLamps(r)); land.runways[name] = { va: instanced('lamps', upload(v), [['iAt', 4], ['iCol', 4], ['iSeed', 1]], 0), n: v.length / 9 }; }
  const best = glints.sort((a, b) => b.rank - a.rank).slice(0, GLINT_MAX);
  land.glints = { va: instanced('glints', upload(new Float32Array(best.flatMap(g => g.v))), [['iAt', 4], ['iCol', 4], ['iPar', 3]]), n: best.length };
}
// How much light the street lamps together throw on each part of the land, 0 to 1: lamps per 100 m square, blurred,
// looked up for every second pixel of the distance image. So a town glows as a whole and the hill in front stays dark.
function streetLight(lamps) {
  const N = 320, CELL = 100, cell = (x, y) => { const i = Math.floor(x / CELL) + N / 2, j = Math.floor(y / CELL) + N / 2; return i > 1 && j > 1 && i < N - 2 && j < N - 2 ? j * N + i : 0; };
  let grid = new Float32Array(N * N);
  for (let i = 0; i < lamps.length; i += 9) grid[cell(lamps[i] * lamps[i + 3], lamps[i + 1] * lamps[i + 3])]++;
  grid[0] = 0;
  for (const step of [1, N, 1, N, 1, N]) { const g = new Float32Array(N * N); for (let i = N; i < g.length - N; i++) g[i] = (grid[i - step] + grid[i] + grid[i + step]) / 3; grid = g; }
  const w = land.dw >> 1, h = land.dh >> 1, p = land.pic, px = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const el = (p.top_deg - (y + 0.5) / h * (p.top_deg - p.bottom_deg)) * DEG, flat = Math.cos(el);
    for (let x = 0; x < w; x++) {
      const i = y * 2 * land.dw + x * 2, r = land.far[i] * flat; if (!r || land.water[i]) continue;
      const az = (p.left_edge_azimuth_deg + (x + 0.5) / w * 360) * DEG;
      px[y * w + x] = 255 * (1 - Math.exp(-grid[cell(r * Math.sin(az), r * Math.cos(az))] / 2.5));
    }
  }
  gl.deleteTexture(land.street); land.street = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, land.street);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, px); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return px;
}
// Lit windows, in storeys and even columns on the house walls. A wall is where the distance image stays equally far
// from one row to the next (a roof or the ground does not). Upright runs in neighbouring columns make a wall,
// split where it turns a corner. Only where street lamps are near; the shader leaves out what is green (trees).
function litWindows(street) {
  const { far, water, dw: w, dh: h, pic: p } = land, out = [], rnd = rng(77), rowDeg = (p.top_deg - p.bottom_deg) / h, step = 2 * Math.PI / w;
  const cosE = [], tanE = []; for (let y = 0; y < h; y++) { const e = (p.top_deg - (y + 0.25) * rowDeg) * DEG; cosE.push(Math.cos(e)); tanE.push(Math.tan(e)); }
  const azAt = x => p.left_edge_azimuth_deg * DEG + (x + 0.25) * step, first = Math.max(1, Math.floor((p.top_deg - 4) / rowDeg)), last = Math.min(h - 1, Math.floor((p.top_deg + 30) / rowDeg));
  let open = [];
  for (let x = 0; x < w; x++) {
    const runs = [];
    for (let y = first, y0 = -1, sum = 0; y < last; y++) {
      const i = y * w + x, r = far[i] * cosE[y], r2 = far[i + w] * cosE[y + 1];
      const same = r > 0 && !water[i] && street[(y >> 1) * (w >> 1) + (x >> 1)] > 8 && Math.abs(r2 - r) < r * (step * 0.3 + 0.0002);
      if (same) { if (y0 < 0) { y0 = y; sum = 0; } sum += r; }
      else if (y0 >= 0) { const m = sum / (y - y0); runs.push({ y0, y1: y, r: m, P: [m * Math.sin(azAt(x)), m * Math.cos(azAt(x))] }); y0 = -1; }
    }
    const next = [];
    for (const run of runs) {
      let k = -1, best = 0.4;   // the wall to the left that shares most of its height with this one
      open.forEach((wall, i) => {
        const q = wall[wall.length - 1]; if (Math.abs(q.r - run.r) > run.r * step * 3) return;
        const shared = (Math.min(q.y1, run.y1) - Math.max(q.y0, run.y0)) / (Math.max(q.y1, run.y1) - Math.min(q.y0, run.y0)); if (shared > best) { best = shared; k = i; }
      });
      const wall = k < 0 ? [] : open.splice(k, 1)[0]; wall.push(run); next.push(wall);
    }
    for (const wall of open) flats(wall);
    open = next;
  }
  for (const wall of open) flats(wall);
  return out;

  function flats(wall) {
    const n = wall.length, A = wall[0], B = wall[n - 1], px = A.r * step, dx = B.P[0] - A.P[0], dy = B.P[1] - A.P[1], L = Math.hypot(dx, dy);
    if (n > 2) {   // the point furthest from the straight line between both ends is a corner
      let far = 0, at = 0; wall.forEach((q, i) => { const d = Math.abs((q.P[0] - A.P[0]) * dy - (q.P[1] - A.P[1]) * dx) / (L || 1); if (d > far) { far = d; at = i; } });
      if (far > Math.max(1.2, px * 0.6)) { flats(wall.slice(0, at + 1)); flats(wall.slice(at)); return; }
    }
    const mid = v => v.sort((a, b) => a - b)[v.length >> 1], top = mid(wall.map(q => q.r * tanE[q.y0])) + px / 2, foot = mid(wall.map(q => q.r * tanE[q.y1])) - px / 2;
    const across = n * px, W = Math.max(L + px, across), t = n > 2 ? [dx / L, dy / L] : [A.P[1] / A.r, -A.P[0] / A.r];
    if (top - foot < 2.4 || W < 3 || across / W < 0.25) return;
    const cols = Math.floor((W - 0.8) / 2.8), rows = Math.floor((top - foot - 0.2) / 2.8), gap = W / cols, c = [(A.P[0] + B.P[0]) / 2, (A.P[1] + B.P[1]) / 2];
    const awake = 0.06 + 0.4 * rnd() * rnd(), shape = clamp(Math.round(8 * across / W), 1, 8);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (rnd() > awake) continue;
      const u = (i + 0.5) * gap - W / 2, z = top - 1.5 - 2.8 * j, q = wall[clamp(Math.floor((i + 0.5) / cols * n), 0, n - 1)];
      if (z + 0.7 > q.r * tanE[q.y0] + px / 2 || z - 0.7 < q.r * tanE[q.y1] - px / 2) continue;   // hidden here, or above a slanting edge
      const P = [c[0] + t[0] * u, c[1] + t[1] * u, z], d = len(P);
      out.push(...norm(P), d, ...windowColor(rnd()), 40 * Math.exp(0.6 * (rnd() + rnd() + rnd() - 1.5)) / (d * d), shape + rnd() * 0.99);
    }
  }
}
const LAMP_SIDEWAYS = 0.12, GLINT_MAX = 1600;
// Red warning light at the top of the Uetliberg TV tower: place from the house model, brightness and flashing invented.
// It comes last in the buffer and stays on when the street lamps are switched off
const TV_MAST = { az: 256.05, el: 2.05, d: 8466, cd: 2000 };
// Does this lamp stand behind a lake, seen from here? Then: top of its reflection, heights of eye and lamp above the water
function glintOf(az, el, d) {
  const step = (land.pic.top_deg - land.pic.bottom_deg) / land.dh;
  for (let e = el - step; e > Math.max(el - 3.5, -5); e -= step) {
    const i = distIndex(az, e); if (i < 0 || !land.water[i] || land.far[i] > d) continue;
    const r = land.far[i], level = TOWER.eye + r * Math.sin(e * DEG) + sag(r * r);
    const lake = Object.values(LAKES).find(l => Math.abs(l - level) < 12); if (!lake) return null;
    const above = TOWER.eye + d * Math.sin(el * DEG) + sag(d * d) - lake;
    return above > 0 && above < 130 ? { top: e + step, eye: TOWER.eye - lake, above: Math.max(above, 6) } : null;
  }
  return null;
}
async function loadLand() {
  try {
    const m = await asset('manifest.json', 'json', 'no-cache');
    if (m.version !== 1) throw new Error('unknown manifest version ' + m.version);
    land.pic = m.picture; land.dayFiles = m.day; $('dayBtn').hidden = !m.day;   // sets from before the day picture have none
    if (m.credits && m.credits.length) {
      const osm = s => /openstreetmap/i.test(s) ? `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${esc(s)}</a>` : esc(s);
      $('mapCredit').innerHTML = m.credits.map(osm).join(', ');
    }
    skyState(performance.now(), true);
    const order = night < 0.5 ? ['dusk', 'dark'] : ['dark', 'dusk'], names = { dusk: m.dusk, dark: m.night };
    await Promise.all([loadDistance(m.distance, m.picture), loadTiles(order[0], names[order[0]], m.picture)]);
    land.state = 'ready';
    await loadLamps(m.lamps);
    await loadTiles(order[1], names[order[1]], m.picture);
    land.state = 'complete';
    if (dayOn()) await loadDay();                // chosen early, or the graphics card was reset
  } catch (e) { console.error('Landscape:', e); if (land.state === 'loading') land.state = 'failed'; }
}
// The day picture is only fetched when it is asked for
async function loadDay() {
  if (land.has.day) return;
  if (!land.dayFiles) { setSun(null); return; }  // ?sun=42 with a set that has no day picture
  try { await loadTiles('day', land.dayFiles, land.pic); }
  catch (e) { console.error('Day picture:', e); if (dayOn()) setSun(null); return; }
  skyState(performance.now(), true); dropExposure();
}
const dayOn = () => forcedSun === DAY_LIGHT.sunEl, daylight = () => dayOn() && !!land.has.day;
const landDrawn = () => land.state === 'ready' || land.state === 'complete';
function landUniforms(u) {
  gl.uniform1i(u.uDusk, 1); gl.uniform1i(u.uDark, 2); gl.uniform1i(u.uDist, 3);
  gl.uniform1f(u.uLand, landDrawn() ? 1 : 0); if (!landDrawn()) return;
  const p = land.pic;
  gl.uniform4f(u.uPic, p.width, p.height, p.top_deg, p.bottom_deg); gl.uniform1f(u.uLeft, p.left_edge_azimuth_deg);
  gl.uniform3f(u.uTile, p.width / p.tile_width, p.tile_width, GUTTER); gl.uniform2f(u.uDistSize, land.dw, land.dh);
  gl.uniform1f(u.uPicMix, daylight() || !land.has.dark ? 0 : !land.has.dusk ? 1 : night);
}
function bindLand() {
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, daylight() ? land.day : land.dusk);   // by day in place of the evening one
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D_ARRAY, land.dark);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, land.dist);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, land.street);
  gl.activeTexture(gl.TEXTURE0);
}

const view = { quality: 1, w: 0, h: 0, dpr: 1, px: 1, tanX: 1, tanY: 1 };
// Long exposure: the brightest value each pixel has seen since the camera last moved
const expo = { on: false, tex: null, fb: null, f: null, u: null, fov: 0, since: 0 };
function dropExposure() { if (expo.fb) { gl.deleteFramebuffer(expo.fb); gl.deleteTexture(expo.tex); } expo.fb = expo.tex = null; }
function expose(now) {
  const { w, h } = view;
  if (!expo.fb) {
    expo.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, expo.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, floatOK ? gl.RGBA16F : gl.RGBA8, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    expo.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, expo.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, expo.tex, 0); expo.f = null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, expo.fb);
  if (!expo.f || dot(expo.f, cam.f) < 1 - 2e-8 || dot(expo.u, cam.u) < 1 - 1e-6 || Math.abs(expo.fov / cam.fov - 1) > 0.0002) {
    expo.f = cam.f; expo.u = cam.u; expo.fov = cam.fov; expo.since = now; gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(prog.copy.p); gl.bindVertexArray(vao.copy); gl.bindTexture(gl.TEXTURE_2D, target.tex);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.blendEquation(gl.FUNC_ADD);
  return expo.tex;
}

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2) * view.quality;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  // Smooth outlines of the aircraft. Costly, so with the waves off on a fine screen
  // only while one is large enough to show it, and then 2x: hardly different from 4x, for a third of the extra work
  const cssPx = ac => { const g = geometry(ac.key); return Math.max(g.L, g.span) / len(ac.P) / view.tanY * canvas.clientHeight / 2; };
  const smoothed = waves || dpr < 1.5 ? 4 : visible().some(ac => cssPx(ac) > (view.smoothed ? 30 : 45) && partlyVisible(ac)) ? 2 : 0;
  const sameSize = w === view.w && h === view.h;
  if (target && sameSize && smoothed === view.smoothed) return;
  Object.assign(view, { w, h, dpr, smoothed, px: dpr * clamp(Math.min(w, h) / dpr / 820, 0.72, 1.5) });
  if (!sameSize) { canvas.width = w; canvas.height = h; dropExposure(); }
  if (target) { gl.deleteFramebuffer(target.ms); gl.deleteFramebuffer(target.fb); gl.deleteTexture(target.tex); target.rbs.forEach(r => gl.deleteRenderbuffer(r)); }
  const make = (fmt) => {
    const color = fmt ? gl.RGBA16F : gl.RGBA8;
    const samples = Math.min(smoothed, (gl.getInternalformatParameter(gl.RENDERBUFFER, color, gl.SAMPLES) || [0])[0] || 0);
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, color, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok1 = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    const ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    const rbs = [[color, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([f, at]) => {
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, rb); return rb;
    });
    const ok = ok1 && gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    return { ok, tex, fb, ms, rbs };
  };
  target = make(floatOK);
  if (!target.ok && floatOK) { floatOK = false; target = make(false); }
}

// ---------------------------------------------------------------------------
// Airframe meshes: lofted from the figures in SHAPES. Body axes are
// x forward, y right, z up, origin near the wing.
function shapeGeometry(key) {
  const [timingId, name, L, span, r, sweep, engines, er, tip, opt = {}] = SHAPES[key];
  const g = { key, timingId, name, L, span, r, engines, er, tip, opt, nose: 0.45 * L, tail: -0.55 * L, half: span / 2 };
  g.tall = opt.tall || 1;
  g.wingZ = opt.high ? r * 0.85 : -0.55 * r;
  g.tan = Math.tan((sweep + 2) * DEG);
  g.rootC = opt.small || sweep < 10 ? span * 0.11 : span * 0.2;
  g.kinkY = sweep < 10 ? g.half * 0.4 : g.half * 0.36;
  g.kinkC = sweep < 10 ? g.rootC : Math.max(g.rootC - g.tan * (g.kinkY - r), g.rootC * 0.5);
  g.tipC = sweep < 10 ? span * 0.06 : span * 0.042;
  if (WING_AREA[key]) {
    const k = WING_AREA[key] / (g.rootC * r + (g.rootC + g.kinkC) * (g.kinkY - r / 2) + (g.kinkC + g.tipC) * (g.half - g.kinkY));
    g.rootC *= k; g.kinkC *= k; g.tipC *= k;
  }
  g.le0 = opt.small && !opt.high ? 0.02 * L : sweep < 10 ? 0.06 * L : 0.115 * L + span * 0.03;
  const straight = sweep < 10 ? 0.02 : g.tan;
  g.leAt = y => g.le0 - straight * Math.max(0, Math.abs(y) - r * 0.6);
  g.chordAt = y => { y = Math.abs(y); return y < g.kinkY ? mix(g.rootC, g.kinkC, clamp((y - r * 0.5) / (g.kinkY - r * 0.5), 0, 1)) : mix(g.kinkC, g.tipC, (y - g.kinkY) / (g.half - g.kinkY)); };
  const dih = opt.high ? 0.01 : 0.085, flex = opt.high ? 0 : span > 45 ? 0.045 : 0.022;
  g.zAt = y => { y = Math.max(0, Math.abs(y) - r * 0.5); return g.wingZ + y * dih + flex * y * y / g.half; };
  // Wingtip, bending upwards by style: leading edge x y z, chord and slope at each step
  const H = g.half, y1 = H * 0.94, c1 = g.chordAt(y1), wide = Math.sqrt(span / 35.8), STEPS = 4;
  const [len2, cant, back, ct] = { none: [H * 0.06, 6, g.tan, g.tipC], sharklet: [3.3, 80, 0.95, 0.7], blended: [3.2, 78, 0.9, 0.7], split: [3.1, 72, 0.9, 0.6],
    canted: [2.6 * wide, 58, 0.95, g.tipC * 0.5], curved: [4.6, 76, 0.95, 0.6], raked: [H * 0.075, 16, 1.35, g.tipC * 0.25], fence: [H * 0.06, 6, g.tan, g.tipC] }[tip];
  g.tipSteps = []; let x = g.leAt(y1), y = y1, z = g.zAt(y1);
  for (let i = 1; i <= STEPS; i++) {
    const t = i / STEPS, a = cant * DEG * Math.pow(t, 0.7), d = len2 / STEPS;
    y += Math.cos(a) * d; z += Math.sin(a) * d; x -= back * d;
    g.tipSteps.push([x, y, z, mix(c1, ct, t), a]);
  }
  // Wingtip lamps sit at the foot of a winglet, or near the end of a plain tip; a helicopter has them on its sides
  g.lampAt = opt.heli ? [1, r, 0, 0] : g.tipSteps[['none', 'raked', 'fence'].includes(tip) ? 2 : 0];
  // Engines: y, z, front x, length
  g.pods = opt.heli ? [] : opt.rear ? [[r + er * 1.05, 0.35 * r, -0.27 * L, er * 4.1]]
    : engines.map(y => opt.prop ? [y, g.zAt(y) - er * 0.5, g.leAt(y) + 1.7, 6] : [y, g.zAt(y) - er * 1.22, g.leAt(y) + er * 2.1, er * 4.1]);
  // Lamps: forward, right, up. Same names as in settings/aircraft.json
  const [tx, ty, tz, tc] = g.lampAt, xb = opt.heli ? 2 : g.le0 - g.rootC * 0.45, zb = r * g.tall + 0.1, yl = opt.small ? g.half * 0.5 : r * 1.25;
  g.lamps = { wingLeft: [tx, -ty, tz], wingRight: [tx, ty, tz], tail: [g.tail, 0, r * 0.8 * g.tall], beaconTop: [xb, 0, zb], beaconBottom: [xb, 0, -zb] };
  if (opt.aft === 'tips') Object.assign(g.lamps, { rearLeft: [tx - tc, -ty, tz], rearRight: [tx - tc, ty, tz] });
  if (!opt.heli) Object.assign(g.lamps, { landingLeft: [g.leAt(yl) + 0.1, -yl, g.zAt(yl) - 0.1], landingRight: [g.leAt(yl) + 0.1, yl, g.zAt(yl) - 0.1] });
  if (!opt.small) g.lamps.nose = [g.nose - r * 2.6, 0, -zb - 1.2];
  return g;
}
function buildMesh(g) {
  const V = [];
  const tri = (a, b, c) => { for (const v of [a, b, c]) V.push(...v); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  // Loft closed rings of points; flat normals pointing away from the ring centres
  const loft = (rings, part, uv, cap = true) => {
    const mid = R => R.reduce((s, p) => [s[0] + p[0] / R.length, s[1] + p[1] / R.length, s[2] + p[2] / R.length], [0, 0, 0]);
    for (let i = 0; i + 1 < rings.length; i++) {
      const A = rings[i], B = rings[i + 1], ma = mid(A), mb = mid(B);
      for (let j = 0; j < A.length; j++) {
        const k = (j + 1) % A.length, P = [A[j], A[k], B[k], B[j]];
        const c = [0, 1, 2].map(q => (P[0][q] + P[1][q] + P[2][q] + P[3][q]) / 4);
        let n = norm(cross(lin(P[2], 1, P[0], -1), lin(P[3], 1, P[1], -1)));
        if (dot(n, lin(c, 1, lin(ma, 0.5, mb, 0.5), -1)) < 0) n = n.map(v => -v);
        quad(...P.map((p, q) => [...p, ...n, ...uv(p, i + (q > 1 ? 1 : 0)), part]));
      }
    }
    if (cap) for (const [R, s] of [[rings[0], -1], [rings[rings.length - 1], 1]]) {
      const m = mid(R), nx = s === -1 ? lin(m, 1, mid(rings[1]), -1) : lin(m, 1, mid(rings[rings.length - 2]), -1), n = norm(nx);
      for (let j = 0; j < R.length; j++) tri([...m, ...n, 0, 0, part], [...R[j], ...n, 0, 0, part], [...R[(j + 1) % R.length], ...n, 0, 0, part]);
    }
  };
  // Aerofoil ring: leading edge at p, chord c, thickness direction n
  const foil = (p, c, th, n) => [[0, 0], [0.12, 0.62], [0.4, 0.6], [1, 0], [0.45, -0.36], [0.12, -0.4]]
    .map(([x, t]) => [p[0] - x * c, p[1] + n[1] * t * th * c, p[2] + n[2] * t * th * c]);

  // Fuselage, smooth-shaded
  const { L, r, nose, tail, opt } = g, NS = 44, NR = 28, rows = [];
  const ln = 3.3 * r, lt = opt.heli ? L * 0.62 : 6.6 * r;
  for (let i = 0; i <= NS; i++) {
    const u = i / NS, s = L * (u < 0.25 ? u * u * 2.4 : 0.15 + (u - 0.25) * 0.85 / 0.75);
    let rad = r, zc = 0;
    if (s < ln) { const k = 1 - s / ln; rad = r * Math.pow(Math.max(1 - k * k, 0), 0.62); zc = -0.2 * r * k * k; }
    if (s > L - lt) { const q = (s - (L - lt)) / lt; rad = r * (1 - 0.92 * Math.pow(q, opt.heli ? 0.6 : 1.7)); zc = (r - rad) * 0.82; }
    rows.push([s, rad, zc]);
  }
  const fp = (i, j) => { const [s, rad, zc] = rows[clamp(i, 0, NS)], a = j / NR * 2 * Math.PI; return [nose - s, Math.sin(a) * rad, (Math.cos(a) * rad + zc) * g.tall]; };
  const fv = (i, j) => {
    const p = fp(i, j), a = j / NR * 2 * Math.PI;
    let n = cross(lin(fp(i + 1, j), 1, fp(i - 1, j), -1), lin(fp(i, j + 1), 1, fp(i, j - 1), -1));
    if (len(n) < 1e-9) n = [i ? -1 : 1, 0, 0];
    n = norm(n); if (dot(n, [i === 0 ? 1 : 0, Math.sin(a), Math.cos(a)]) < 0) n = n.map(v => -v);
    return [...p, ...n, rows[i][0], rows[i][0] / L, 0];
  };
  for (let i = 0; i < NS; i++) for (let j = 0; j < NR; j++) quad(fv(i, j), fv(i, j + 1), fv(i + 1, j + 1), fv(i + 1, j));

  const none = () => [0, 0];
  const H = g.half;
  if (!opt.heli) for (const s of [-1, 1]) {
    // Wing, then a wingtip that bends upwards by style
    const st = [r * 0.3, g.kinkY, H * 0.7, H * 0.94].map((y, i) => foil([g.leAt(y), s * y, g.zAt(y)], g.chordAt(y), [0.14, 0.12, 0.105, 0.1][i], [0, 0, 1]));
    const y1 = H * 0.94, x1 = g.leAt(y1), z1 = g.zAt(y1), c1 = g.chordAt(y1), k = g.span / 35.8;
    const w = g.tipSteps.map(([x, y, z, c, a]) => foil([x, s * y, z], c, 0.09, [0, -s * Math.sin(a), Math.cos(a)]));
    loft([...st, ...w], 1, none);
    if (g.tip === 'split') loft([foil([x1 - 0.5, s * (y1 + 0.6), z1], c1 * 0.6, 0.09, [0, 0, 1]), foil([x1 - 1.7, s * (y1 + 1.5), z1 - 1.3], 0.35, 0.09, [0, s * 0.8, 0.6])], 1, none);
    if (g.tip === 'fence') loft([-0.9, 0, 0.9].map(h => foil([x1 - g.tan * H * 0.06 - Math.abs(h) * 0.7, s * H, g.zAt(H) + h * k], g.tipC * (1 - Math.abs(h) * 0.45), 0.07, [0, 1, 0])), 1, none);

    // Tailplane
    const hs = g.span * (opt.small ? 0.19 : 0.175), tz = opt.ttail ? 0 : r * 0.42, cT = g.span * 0.105, fin = finOf(g);
    const base = opt.ttail ? [fin.tipX + cT * 0.1, fin.tipZ] : [tail + cT * 1.12 + L * 0.02, tz * g.tall];
    loft([0, 1].map(t => foil([base[0] - t * hs * (g.tan > 0.2 ? 0.68 : 0.12), s * mix(opt.ttail ? 0 : r * 0.15, hs, t), base[1] + t * hs * 0.08], mix(cT, cT * 0.42, t), 0.09, [0, 0, 1])), 1, none);

    // Engines
    for (const [y, z, x, el] of g.pods) {
      if (opt.rear) loft([0.5 * r, y].map(q => foil([x - el * 0.25, s * q, z], el * 0.5, 0.12, [0, 0, 1])), 1, none);   // the stub that holds it
      const prof = [[0, 0.9], [0.05, 1], [0.3, 1.04], [0.58, 0.94], [0.78, 0.66], [1, 0.36]];
      const ring = ([t, q]) => Array.from({ length: 16 }, (_, j) => { const a = j / 8 * Math.PI; return [x - t * el, s * y + Math.sin(a) * g.er * q, z + Math.cos(a) * g.er * q]; });
      loft(prof.map(ring), 3, none, false);
      loft([ring([0.03, 0.88]), ring([0.04, 0.02])], 4, none);
    }
  }
  // Fin, with chord/height coordinates for the livery
  if (!opt.heli) {
    const f = finOf(g);
    const at = t => foil([mix(f.x, f.tipX, t), 0, mix(f.z, f.tipZ, t)], mix(f.c, f.tipC, t), 0.09, [0, 1, 0]);
    const N = 5;
    loft(Array.from({ length: N + 1 }, (_, i) => at(i / N)), 2, p => finUv(f, p[0], p[2]));
  }
  if (opt.heli) {
    const post = (x, z0, z1, q) => loft([z0, z1].map(z => [[q, q], [-q, q], [-q, -q], [q, -q]].map(([a, b]) => [x + a, b, z])), 3, none);
    const disc = (c, rad, u, v) => { for (let j = 0; j < 48; j++) tri(...[null, j, j + 1].map(q => { const a = q / 24 * Math.PI; return [...(q === null ? c : lin(c, 1, lin(u, Math.cos(a) * rad, v, Math.sin(a) * rad), 1)), 0, 0, 1, 0, 0, 5]; })); };
    const xr = 1.2, zr = r * 1.3, xt = tail + 0.5, zt = r * 1.1;
    post(xr, r * 0.8, zr + 0.12, 0.16);
    loft([[xt + 0.9, 0.55 * r, 1.3], [xt - 0.3, 2.1 * r, 0.7]].map(([x, z, c]) => foil([x, 0, z], c, 0.09, [0, 1, 0])), 2, none);
    // Last, because they are see-through: the turning rotors as faint discs
    disc([xr, 0, zr], 5.5, [1, 0, 0], [0, 1, 0]); disc([xt, 0.25, zt], 0.95, [1, 0, 0], [0, 0, 1]);
  }
  const data = new Float32Array(V), buf = gl.createBuffer(), va = gl.createVertexArray(), a = prog.mesh.a;
  gl.bindVertexArray(va); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  for (const [k, off] of [['aP', 0], ['aN', 12], ['aUv', 24]]) { gl.enableVertexAttribArray(a[k]); gl.vertexAttribPointer(a[k], 3, gl.FLOAT, false, 36, off); }
  gl.bindVertexArray(null);
  return { va, n: data.length / 9 };
}
// Place on the fin: metres from the emblem's centre, over fin height
function finUv(f, x, z) {
  const h = f.tipZ - f.z, t = 0.55;
  return [(x - mix(f.x, f.tipX, t) + mix(f.c, f.tipC, t) * 0.52) / h, (z - mix(f.z, f.tipZ, t)) / h];
}
function finOf(g) {
  const h = g.opt.small ? g.L * 0.13 : g.span * 0.145 + 0.8, c = g.opt.small ? g.L * 0.14 : g.span * 0.165;
  const x = g.tail + c + g.L * 0.045, z = g.r * 0.7 * g.tall;
  return { x, z, c, tipX: x - h * 0.86, tipZ: z + h, tipC: c * 0.38 };
}

// ---------------------------------------------------------------------------
// Settings files and aircraft models. A type gets its model once settings/aircraft.json
// and the .glb are there; until then, or if either fails, the simple shape with its own lamps.
// ---------------------------------------------------------------------------
let fleet = {};                 // types from settings/aircraft.json
const models = {};              // name -> { state, geo, vertices, index }
let modelsLoaded = 0;
const LAMP_NAMES = ['wingLeft', 'wingRight', 'tail', 'beaconTop', 'beaconBottom'], MORE_LAMPS = ['rearLeft', 'rearRight', 'landingLeft', 'landingRight', 'nose'];
const isPoint = p => Array.isArray(p) && p.length === 3 && p.every(v => typeof v === 'number' && Math.abs(v) < 60);
const timingOf = key => TYPE_BY_ID[fleet[key]?.timing] ? fleet[key].timing : SHAPES[key][0];

async function loadSettings() {
  const read = async name => {
    const res = await fetch(SOURCES.settings + name, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json(); if (d.version !== 1 || !d.types || typeof d.types !== 'object') throw new Error('unknown format'); return d.types;
  };
  await Promise.all([
    read('light-timings.json').then(d => TYPES.forEach(t => { timing[t.id] = fileTiming(d[t.id], t); })).catch(e => console.warn('Light timings: built-in values,', e.message)),
    read('aircraft.json').then(d => { fleet = d; geoCache = {}; meshCache = {}; modelsLoaded++; }).catch(e => console.warn('Aircraft settings: simple shapes,', e.message)),
  ]);
}
// Reads the glTF 2 files of models/models.py and nothing more general: one mesh, one piece per part, no textures
const PART_NO = { body: 0, wing: 1, fin: 2, engine: 3, dark: 4, window: 6 };
function readModel(buf) {
  const head = new DataView(buf); if (head.getUint32(0, true) !== 0x46546C67 || head.getUint32(4, true) !== 2) throw new Error('not a glTF 2 file');
  const jl = head.getUint32(12, true), doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jl))), bin = 28 + jl;
  const read = i => {
    const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType], n = a.count * (a.type === 'VEC3' ? 3 : 1), at = bin + (v.byteOffset || 0) + (a.byteOffset || 0);
    if (!T || v.byteStride) throw new Error('unexpected layout'); return new T(buf.slice(at, at + n * T.BYTES_PER_ELEMENT));
  };
  const node = doc.nodes.find(n => n.mesh !== undefined), geo = Object.fromEntries(Object.entries(node.extras).map(([k, v]) => [k, JSON.parse(v)])), prims = doc.meshes[node.mesh].primitives;
  const f = geo.fin, L = geo.length, sets = prims.map(p => ({ part: PART_NO[doc.materials[p.material].name] ?? 1, P: read(p.attributes.POSITION), N: read(p.attributes.NORMAL), I: read(p.indices) }));
  const vertices = new Float32Array(sets.reduce((n, s) => n + s.P.length * 3, 0)), index = new Uint32Array(sets.reduce((n, s) => n + s.I.length, 0));
  let v = 0, k = 0;
  for (const { part, P, N, I } of sets) {
    const first = v / 9;
    for (let i = 0; i < P.length; i += 3) {   // glTF: left, up, forward. Here: forward, right, up
      const x = P[i + 2], y = -P[i], z = P[i + 1], s = 0.45 * L - x;
      vertices.set([x, y, z, N[i + 2], -N[i], N[i + 1], ...(part === 2 ? finUv(f, x, z) : [s, s / L]), part], v); v += 9;
    }
    for (const i of I) index[k++] = first + i;
  }
  return { geo, vertices, index };
}
async function loadModel(name) {
  const m = models[name] = { state: 'loading' };
  try {
    const res = await fetch(`${SOURCES.models}${name}.glb`, { cache: 'no-cache' }); if (!res.ok) throw new Error('HTTP ' + res.status);
    Object.assign(m, readModel(await res.arrayBuffer()), { state: 'ready' });
    for (const key of Object.keys(fleet)) if (fleet[key].model === name) { delete geoCache[key]; delete meshCache[key]; }
    modelsLoaded++;
  } catch (e) { m.state = 'failed'; console.warn(`Model ${name}: simple shape instead,`, e.message); }
}
function modelGeometry(key) {
  const simple = shapeGeometry(key), f = fleet[key]; simple.timingId = timingOf(key);
  if (!f || typeof f.model !== 'string' || !/^\w+$/.test(f.model) || !f.lamps || !LAMP_NAMES.every(n => isPoint(f.lamps[n]))) return simple;
  if (!models[f.model]) loadModel(f.model);
  const m = models[f.model]; if (m.state !== 'ready') return simple;
  const { length: L, span, radius: r, pods, half_height } = m.geo;
  return { ...simple, model: m, L, span, r, half: span / 2, tall: half_height / r, opt: { ...simple.opt, decks: m.geo.windows ? 0 : simple.opt.decks }, nose: 0.45 * L, tail: f.lamps.tail[0], pods, er: pods.length ? Math.max(...pods.map(p => p[4])) : 0,
    lamps: Object.fromEntries([...LAMP_NAMES, ...MORE_LAMPS].filter(n => isPoint(f.lamps[n])).map(n => [n, f.lamps[n]])) };
}
function uploadModel({ vertices, index }) {
  const va = gl.createVertexArray(), a = prog.mesh.a; gl.bindVertexArray(va);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
  for (const [k, off] of [['aP', 0], ['aN', 12], ['aUv', 24]]) { gl.enableVertexAttribArray(a[k]); gl.vertexAttribPointer(a[k], 3, gl.FLOAT, false, 36, off); }
  gl.bindVertexArray(null);
  return { va, n: index.length, indexed: true };
}
let geoCache = {};
const geometry = key => geoCache[key] || (geoCache[key] = modelGeometry(key));
const meshFor = key => { const g = geometry(key); return meshCache[key] || (meshCache[key] = g.model ? (g.model.va || (g.model.va = uploadModel(g.model))) : buildMesh(g)); };

// ---------------------------------------------------------------------------
// Aircraft. Here all are simulated and run along a path; where they come from is
// decided by `flights`, see below.
// ---------------------------------------------------------------------------
const S = { fast: false, target: null, pinned: false, lostAt: 0 };
let sims = [];

// The seed goes through rng(): hash() alone is nearly the same for ids that differ only in the last digit
function newAircraft(id, key) {
  return { id, key, P: [0, 5000, 1000], hdg: 0, pitch: 0, roll: 0, alt: 0, gs: 0, vr: 0, fade: 0, land: 0, nose: 0, gone: false,
    seed: rng(hash(id) * 4294967296)(), trail: [], trailAt: 0 };
}
// Latitude, longitude and height above sea level (m) to metres from the eye.
// Through earth-centred coordinates, so that directions match the pictures.
const fromTower = (() => {
  const a = 6378137, e2 = 0.00669437999014, geoid = GEOID_FT * FT;
  const ecef = (lat, lon, h) => { const p = lat * DEG, l = lon * DEG, n = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2); return [(n + h) * Math.cos(p) * Math.cos(l), (n + h) * Math.cos(p) * Math.sin(l), (n * (1 - e2) + h) * Math.sin(p)]; };
  const o = ecef(TOWER.lat, TOWER.lon, TOWER.eye + geoid), p = TOWER.lat * DEG, l = TOWER.lon * DEG;
  const E = [-Math.sin(l), Math.cos(l), 0], N = [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)], U = [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
  return (lat, lon, h) => {
    const d = lin(ecef(lat, lon, h + geoid), 1, o, -1), x = dot(d, E), y = dot(d, N);
    return [x, y, dot(d, U) + (1 - REFRACTION) * (x * x + y * y) / (2 * EARTH_R)];   // light bends down along with the ground a little
  };
})();
const sag = d2 => REFRACTION * d2 / (2 * EARTH_R);
const altToZ = ft => ft * FT - TOWER.eye;

function attitude(ac, gsMs, vrMs, turn, dt) {
  const gamma = Math.atan2(vrMs, Math.max(gsMs, 30)) / DEG, big = !SHAPES[ac.key][9]?.heli;
  const aoa = ac.down ? 0 : !big ? -2 : ac.alt < 6000 && vrMs < 0 ? 5.5 : 3, bank = clamp(Math.atan(gsMs * turn * DEG / 9.81) / DEG, -28, 28);
  const k = dt > 0 ? 1 - Math.exp(-dt * 0.9) : 1;
  ac.gamma = gamma; ac.pitch = mix(ac.pitch, gamma + aoa, k); ac.roll = mix(ac.roll, bank, k);
}
function setLamps(ac, dt) {
  const k = 1 - Math.exp(-dt * 5), heli = !!SHAPES[ac.key][9]?.heli;
  ac.land = mix(ac.land, ac.alt < LANDING_LIGHTS_FT && !ac.lampsOff ? 1 : 0, k);
  ac.nose = mix(ac.nose, ac.alt < GEAR_FT && ac.vr < 200 && !heli ? 1 : 0, k);
}

// ---------- Runway lights. Only a runway in use is lit: one that an aircraft was seen landing on lately ----------
// Lamps as pairs, metres past the landing threshold and to the right of the centre line, from OpenStreetMap
// (navigationaid = als, rwt, rwe, rwc, papi). Colours towards the far end as in ICAO Annex 14. Runway 28 is seen
// from the side and mostly hidden, so it has its edge lamps only. z: height of both ends above sea level
const RUNWAYS = {
  34: { from: THR34, to: THR16, z: [423.5, 423.5], lamps: {
    approach: [-798,1.5,-798,-0.2,-798,-1.8,-768,20.9,-768,26.1,-768,23.5,-768,18.4,-768,15.3,-768,10,-768,7.4,-768,12.6,-768,1.3,-768,-0.3,-768,-1.9,-768,-10.5,-768,-7.8,-768,-18.4,-768,-13,-768,-15.7,-768,-23.8,-768,-21,-768,-26.5,-737,1.4,-736,-0.2,-736,-1.9,-706,1.4,-706,-0.2,-706,-1.9,-676,1.5,-676,-0.1,-676,-1.7,-645,1.5,-645,-0.1,-645,-1.8,-616,-20.2,-616,-22.7,-616,-17.7,-616,-14.9,-616,-12.2,-616,-9.3,-616,-7,-616,-0.9,-616,0.7,-616,6.5,-616,9.1,-616,11.7,-616,14.7,-616,17.1,-616,20,-616,22.8,-586,-0.8,-586,0.8,-556,-1,-556,0.6,-527,-0.9,-527,0.7,-496,-0.7,-496,0.9,-464,-18.8,-464,5,-464,-15.9,-464,7.9,-464,-13.2,-464,10.5,-464,-10.6,-464,13.2,-464,-7.9,-464,15.9,-464,-5.2,-464,18.6,-308,-15.1,-308,-12.3,-308,-9.6,-308,-6.9,-308,-4.4,-308,4.1,-308,6.8,-308,9.5,-308,12.2,-308,15,-157,-11.3,-157,-8.5,-157,-6,-157,-3.2,-157,3,-157,5.7,-157,8.5,-157,11.2],
    threshold: [-8,-38.7,-8,-28.4,-8,-31.6,-8,-41.5,-8,-36.4,-8,-22.3,-8,-34.2,-8,-19.6,-8,-16.4,-8,-25.6,-8,-4.5,-8,-1.5,-8,-10.5,-8,-13.6,-8,-7.5,-8,1.6,-8,13.4,-8,16.6,-8,10.5,-8,4.3,-8,7.5,-8,28.7,-8,31.6,-8,22.4,-8,25.9,-8,36.6,-8,19.4,-8,33.9,-8,41.4,-8,39.1],
    edge: [19,31.1,19,-31.1,50,30.9,50,-30.9,82,-31.3,82,31.5,112,30.8,112,-31,143,-30.9,143,31.1,174,-30.8,174,31.1,204,-30.8,205,31.3,236,-30.9,236,31.1,267,31,267,-30.8,297,-30.7,297,31.1,329,31.3,329,-30.9,360,-30.9,360,31.1,390,31.2,390,-30.9,421,31,421,-31.1,453,-31,453,31.1,483,-31.2,483,31.1,513,31.3,513,-30.9,722,31.2,723,-30.8,753,-30.9,754,31.2,784,31.2,784,-30.7,815,-30.9,816,31.1,845,31.2,845,-30.9,877,31.1,877,-30.8,906,-30.9,907,31.2,935,31.3,935,-30.9,964,31.2,965,-31,996,-30.7,1025,-31.1,1054,-31.1,1141,31.3,1170,-30.9,1199,-30.8,1228,-30.8,1257,31.3,1286,-30.9,1286,31.2,1315,31.3,1315,-30.8,1344,-30.8,1344,31,1374,-31.3,1403,-30.9,1431,-31,1461,-31.3,1489,-31.1,1519,-30.7,1548,31.1,1548,-30.7,1577,31.1,1577,-31,1606,-30.9,1606,31.1,1635,31.4,1635,-31,1664,-31.1,1664,30.9,1693,-31,1693,31.5,1722,31.2,1722,-31.1,1751,31.4,1751,-31.1,1780,-31,1780,31.1,1809,-30.8,1838,-31,1867,31.6,1868,-30.9,1899,-31,1899,31.4,1929,-31,1930,31.6,1960,31.1,1960,-30.9,1989,-30.8,1990,31.2,2020,-30.8,2020,31.1,2050,-31,2050,31.4,2080,-30.9,2080,31,2110,31.1,2110,-31,2140,31.4,2140,-30.9,2170,-31.1,2170,31.3,2200,31.1,2200,-30.8,2230,-31,2230,31.2,2260,-30.8,2260,31.3,2289,-30.8,2290,31.3,2320,31,2320,-31,2349,31.2,2350,-31,2380,31.3,2380,-30.7,2409,31.2,2410,-30.8,2440,31.1,2440,-30.9,2469,-30.9,2470,30.9,2498,-31,2527,-31.1,2555,-30.9,2584,-30.8,2613,31.1,2613,-31,2643,31.1],
    edgeEnd: [2643,-31,2673,-31.1,2673,31.1,2703,31.1,2703,-30.8,2733,31.4,2733,-31,2763,31.4,2763,-30.8,2793,-31,2793,31.3,2823,31.2,2823,-30.7,2853,-31,2853,31.3,2883,-31,2883,30.9,2913,31.1,2913,-30.9,2943,31,2943,-30.9,2973,-31,2973,31.1,3003,-30.9,3003,30.9,3033,-30.8,3033,31.1,3063,31,3063,-31.1,3093,-30.9,3093,31.3,3123,31.3,3153,31.3],
    centre: [14,0.6,29,0.6,44,0.5,59,0.7,74,0.6,89,0.6,104,0.6,119,0.5,134,0.5,149,0.7,164,0.6,179,0.7,194,0.7,209,0.6,224,0.7,239,0.7,254,0.7,269,0.6,284,0.7,299,0.7,314,0.7,329,0.6,344,0.6,359,0.8,374,0.7,389,0.8,404,0.6,419,0.8,434,0.8,449,0.7,464,0.8,479,0.8,494,0.7,509,0.7,524,0.8,539,0.8,554,0.7,569,0.7,584,0.7,599,0.6,614,0.7,629,0.7,644,0.7,659,0.7,674,0.9,689,0.7,704,0.7,719,0.9,734,0.8,749,0.8,764,0.8,779,0.6,794,0.7,809,0.7,824,0.7,839,0.8,854,0.7,869,0.8,884,0.7,899,0.7,914,0.8,929,0.8,944,0.8,959,0.9,974,0.7,989,0.8,1004,0.7,1019,0.7,1034,0.7,1049,0.8,1064,0.7,1079,0.8,1094,0.8,1095,-1.3,1109,0.9,1124,0.7,1139,0.8,1154,0.7,1169,0.7,1184,0.8,1199,0.8,1214,0.8,1229,0.7,1244,0.7,1259,0.7,1274,0.7,1289,0.6,1304,0.7,1320,0.8,1334,0.7,1349,0.7,1364,0.7,1379,0.8,1394,0.7,1409,0.8,1424,0.8,1439,0.8,1454,0.7,1469,0.7,1484,0.7,1499,0.7,1514,0.8,1529,0.7,1544,0.7,1559,0.6,1574,0.7,1589,0.7,1604,0.7,1619,0.7,1634,0.7,1649,0.7,1664,0.7,1679,0.7,1694,0.6,1709,0.7,1724,0.7,1739,0.8,1754,0.8,1769,0.7,1784,0.7,1799,0.8,1814,0.8,1829,0.8,1844,0.7,1859,0.7,1874,0.9,1889,0.8,1904,0.6,1919,0.7,1934,0.7,1949,0.7,1964,0.7,1979,0.7,1994,0.8,2009,0.8,2024,0.6,2039,0.8,2054,0.8,2069,0.8,2084,0.7,2099,0.8,2114,0.7,2129,0.7,2144,0.7,2159,0.7,2174,0.7,2189,0.8,2204,0.7,2219,0.7,2234,0.6,2249,0.7,2264,0.7,2279,0.7,2294,0.7,2309,0.6,2324,0.7,2339,0.6,2385,0.5,2401,0.7,2446,0.8,2460,0.7,2504,0.7,2520,0.5,2566,0.6,2581,0.6,2626,0.6,2641,0.7,2686,0.6,2701,0.6,2746,0.6,2761,0.6,2806,0.6,2821,0.7,2866,0.6,2881,0.7,2926,0.7,2941,0.6],
    centreEnd: [2354,0.7,2369,0.7,2417,0.8,2432,0.7,2474,0.7,2488,0.6,2535,0.7,2551,0.6,2596,0.8,2611,0.6,2656,0.6,2671,0.7,2716,0.7,2731,0.6,2776,0.6,2791,0.6,2836,0.5,2851,0.7,2896,0.5,2911,0.6,2956,0.6,2971,0.7,2986,0.7,3001,0.6,3016,0.6,3031,0.6,3046,0.5,3061,0.6,3076,0.6,3091,0.6,3106,0.7,3121,0.6,3136,0.6,3151,0.7,3166,0.6,3181,0.7,3196,0.6,3211,0.6,3225,0.6,3241,0.6],
    papi: [321,-84.8,321,-75.8,321,-66.8,321,-57.8] } },
  28: { from: THR28, to: THR10, z: [432, 426], lamps: { side: [57,30.8,64,-30.9,100,31.1,101,-31.1,145,-31,145,31,189,30.7,189,-30.9,233,31,233,-31.2,278,30.7,278,-30.8,321,-30.9,321,31,365,30.7,365,-30.8,409,-31,409,30.9,453,-30.9,453,31,497,-30.9,497,31,541,-31,541,31.1,629,31.2,629,-30.9,673,31,673,-31,717,-31.3,717,31.1,761,-30.9,761,30.9,805,-31.3,805,31.1,846,-31.1,846,31,930,-31.2,930,31,969,-31,970,30.9,1012,31,1013,-30.9,1044,31.1,1044,-31.2,1081,30.9,1081,-31,1125,30.9,1125,-30.9,1169,31,1169,-31.1,1213,31.1,1213,-31,1257,31.1,1257,-31.1,1301,31,1412,31.1,1495,-31.1,1539,30.9,1539,-31.1,1583,31,1616,31.1,1740,-31.1,1774,30.9,1774,-31.1,1817,-30.8,1817,31,1859,31.1,1901,31.2,1945,31,1989,31,2032,-31,2075,-31.1,2118,-31,2161,30.9,2162,-31.1,2206,-30.9,2206,30.9,2248,-30.8,2248,30.8,2291,-30.9,2291,30.9,2334,31,2334,-30.9,2377,31.1,2377,-31,2418,-31.1,2421,30.9,2444,30.8] } },
};
for (const r of Object.values(RUNWAYS)) {
  const a = fromTower(r.from.lat, r.from.lon, 0), b = fromTower(r.to.lat, r.to.lon, 0);
  r.at = a; r.length = Math.hypot(b[0] - a[0], b[1] - a[1]); r.dir = [(b[0] - a[0]) / r.length, (b[1] - a[1]) / r.length];
}
function onRunway(r, along, right) {
  const x = r.at[0] + r.dir[0] * along + r.dir[1] * right, y = r.at[1] + r.dir[1] * along - r.dir[0] * right;
  return [x, y, mix(...r.z, clamp(along / r.length, 0, 1)) - TOWER.eye - sag(x * x + y * y)];
}
// Colour and candela towards the tower as seen at dusk. Real ones have about eight times as much at full power
const RUNWAY_LAMPS = { approach: [[1, 0.93, 0.8], 2400], threshold: [[0.15, 1, 0.5], 1200], edge: [[1, 0.9, 0.72], 1200], edgeEnd: [[1, 0.75, 0.25], 1200],
  centre: [[1, 0.93, 0.8], 600], centreEnd: [[1, 0.2, 0.12], 360], papi: [[1, 0.16, 0.1], 1800], side: [[1, 0.9, 0.72], 240] };   // PAPI: all red, the tower is below the glide path
function runwayLamps(r) {
  const out = [];
  for (const [kind, at] of Object.entries(r.lamps)) for (let i = 0; i < at.length; i += 2) {
    const P = onRunway(r, at[i], at[i + 1]), d = len(P), [c, cd] = RUNWAY_LAMPS[kind];
    if (inFront(P)) out.push(...norm(P), d, ...c, cd / (d * d), 0);
  }
  return out;
}
// Arrivals on both can be on their way at once. Each runway goes by its own last arrival, so they never take turns
const RUNWAY_HOLD = 600;                    // stays lit this long after the last arrival, seconds of flights.clock()
const runwayOn = { 34: 0, 28: 0 }, landedAt = { 34: -Infinity, 28: -Infinity };
// The runway this aircraft is landing on: lined up, close enough, low enough and not climbing
function runwayFor(ac) {
  for (const [name, r] of Object.entries(RUNWAYS)) {
    const x = ac.P[0] - r.at[0], y = ac.P[1] - r.at[1], along = x * r.dir[0] + y * r.dir[1], right = x * r.dir[1] - y * r.dir[0];
    if (along > -20000 && along < r.length && Math.abs(right) < 200 + 0.05 * Math.abs(along) && ac.vr < 100 && ac.alt * FT - r.z[0] < 200 + 0.12 * Math.max(0, -along)
      && Math.abs(angDiff(ac.hdg, azOf(r.dir))) < 15) return name;
  }
  return null;
}
function darkRunways() { for (const name in landedAt) landedAt[name] = -Infinity; }
function stepRunways(dt, now) {
  const t = flights.clock(now);
  for (const ac of visible()) {
    const name = !ac.gone && runwayFor(ac); if (!name) continue;
    if (flights.oneRunway) darkRunways();
    landedAt[name] = t;
  }
  for (const name in runwayOn) runwayOn[name] = clamp(runwayOn[name] + (t - landedAt[name] < RUNWAY_HOLD ? dt : -dt) / 2, 0, 1);
}

// ---------- Simulated flights: x east, y north in nm from the tower, altitude ft, speed kt ----------
const THR28nm = toNm(THR28.lat, THR28.lon);
// By metres past the green lamps and feet above the runway. Touchdown is beside the PAPI
const TOUCH34 = 330, GROUND34 = RUNWAYS[34].z[0] / FT;
const over34 = (along, ft) => [...onRunway(RUNWAYS[34], along, 0).slice(0, 2).map(v => v / NM), GROUND34 + ft];
const final34 = d => over34(TOUCH34 - d * NM, d * 6076 * Math.tan(3.3 * DEG));
const final28 = d => [THR28nm[0] + d * Math.sin(95 * DEG), THR28nm[1] + d * Math.cos(95 * DEG), 1420 + d * 6076 * Math.tan(3.3 * DEG)];
const ROUTES = {
  rwy34: { label: 'Arriving on runway 34', short: 'Runway 34', cls: 'arr', path: [[...final34(10.5), 185], [...final34(8.5), 175], [...final34(6.5), 160], [...final34(4.5), 145], [...final34(2.8), 138], [...final34(1.2), 136], [...final34(0.3), 134],
    [...over34(130, 32), 130], [...over34(480, 0), 122], [...over34(900, 0), 90], [...over34(1400, 0), 55], [...over34(1800, 0), 25]] },
  dep28: { label: 'Departed runway 28, turning left', short: 'Departure', cls: 'dep', path: [[-6, 3.6, 5600, 230], [-5.9, 1, 6700, 250], [-4.2, -1.1, 7900, 270], [-1.4, -1.9, 9100, 290], [1.8, -1.9, 10300, 300], [5.4, -1.3, 11600, 310], [9.4, -0.4, 13000, 320]] },
  east28: { label: 'Turning onto final for runway 28', short: 'Runway 28', cls: 'arr', path: [[2, -1.5, 7900, 230], [5.4, -0.7, 7300, 220], [9, 0.3, 6200, 205], [11.4, 1.9, 5400, 190], [11.2, 3.7, 4950, 185], [...final28(9.6), 175], [...final28(7), 165], [...final28(4), 145], [...final28(1.5), 136]] },
  over: { label: 'Overflight', short: 'Overflight', cls: '', path: [[-12.6, -9.6, 37000, 465], [-3.6, -3.2, 37000, 465], [5.4, 3.2, 37000, 465], [14.4, 9.6, 37000, 465]] },
};
const SIM_KEYS = ['A20N', 'A320', 'A321', 'A333', 'A343', 'A359', 'BCS3', 'E290', 'B738', 'B38M', 'B763', 'B77W', 'B789', 'B748', 'A388', 'DH8D', '~jet'];
const SIM_TAIL = { A20N: 'SWR', A320: 'EDW', A321: 'SWR', A333: 'SWR', A343: 'EDW', A359: 'SWR', BCS3: 'SWR', B738: 'KLM', B38M: 'THY', B763: 'DAL', B77W: 'SWR', B789: 'BAW', A388: 'UAE' };

function flightPath(points) {
  const out = [], n = 60;
  for (let i = 0; i + 1 < points.length; i++) {
    const p0 = points[Math.max(i - 1, 0)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(i + 2, points.length - 1)];
    for (let j = 0; j < n || (i === points.length - 2 && j === n); j++) {
      const t = j / n;
      out.push(p1.map((v, k) => k > 1 ? mix(v, p2[k], t) : 0.5 * (2 * v + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * v + 4 * p2[k] - p3[k]) * t * t + (3 * v - p0[k] - 3 * p2[k] + p3[k]) * t * t * t)));
    }
  }
  let T = 0; const time = [0];
  for (let i = 1; i < out.length; i++) { T += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]) * NM / (out[i][3] * KT); time.push(T); }
  return { pts: out, time, T };
}
function pathAt(path, t) {
  t = clamp(t, 0, path.T);
  let a = 0, b = path.time.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (path.time[m] <= t) a = m; else b = m; }
  const f = clamp((t - path.time[a]) / ((path.time[b] - path.time[a]) || 1), 0, 1);
  return path.pts[a].map((v, k) => mix(v, path.pts[b][k], f));
}
// One stretch of time for all flights, so that 4x speed keeps their distances.
// SAME_ROUTE_S apart on one route is at least 3.2 nm; different routes are apart in height or by 2 nm (see test/).
const traffic = { t: 0, next: 0, last: {}, count: 0 };
const FLIGHTS = 4, SAME_ROUTE_S = 110, ENTRY_S = 25;
const NOT_OVERHEAD = ['DH8D', 'BCS3', 'E290'];
const pick = a => a[Math.floor(Math.random() * a.length)];
function startSim(key, route, t = 0) {
  const ac = newAircraft('sim-' + ++traffic.count, key);
  Object.assign(ac, { route, path: flightPath(ROUTES[route].path), t, tailOf: SIM_TAIL[key] });
  if (!(traffic.last[route] > traffic.t - t)) traffic.last[route] = traffic.t - t;
  sims.push(ac);
  return ac;
}
function autoFlight() {
  const free = ['rwy34', 'rwy34', 'dep28', 'east28', 'over'].filter(r => !(traffic.t - traffic.last[r] < SAME_ROUTE_S));
  if (!free.length) return;
  const route = pick(free), used = sims.map(ac => ac.key);
  startSim(pick(SIM_KEYS.filter(k => !used.includes(k) && (route !== 'over' || !NOT_OVERHEAD.includes(k)))), route);
  traffic.next = traffic.t + ENTRY_S + Math.random() * 30;
}
// So that the sky is not empty at the start: these are already on their way
function firstFlights() {
  startSim('A20N', 'rwy34', 45); startSim('B77W', 'dep28', 70); startSim('A333', 'east28', 150);
  traffic.next = ENTRY_S;
}
function restartFlights() { sims = []; traffic.t = 0; traffic.last = {}; firstFlights(); }
// A chosen flight starts at once. One that has only just entered the same route makes room for it.
function addFlight(key, route) {
  for (const ac of sims) if (ac.route === route && ac.t < SAME_ROUTE_S) ac.gone = true;
  return startSim(key, route);
}
function stepSim(ac, dt) {
  ac.t += dt * (S.fast ? 4 : 1);
  const at = t => pathAt(ac.path, t), p = at(ac.t), a = at(ac.t - 1.5), b = at(ac.t + 1.5), c = at(ac.t + 4.5);
  const h = azOf([b[0] - a[0], b[1] - a[1]]), span = Math.min(ac.t + 1.5, ac.path.T) - Math.max(ac.t - 1.5, 0) || 1;
  const turn = ac.t + 4.5 < ac.path.T ? angDiff(azOf([c[0] - b[0], c[1] - b[1]]), h) / 3 : 0;
  const x = p[0] * NM, y = p[1] * NM;
  ac.P = [x, y, altToZ(p[2]) - sag(x * x + y * y) + 1.8 * geometry(ac.key).r];   // the path is that of the wheels
  ac.down = p[2] < GROUND34 + 1;
  ac.hdg = h; ac.alt = p[2]; ac.gs = p[3]; ac.vr = (b[2] - a[2]) / span * 60;
  attitude(ac, ac.gs * KT, ac.vr * FT / 60, turn, dt);
  if (ac.t > ac.path.T - 1.5) ac.gone = true;
}

function moveSims(dt) {
  for (const ac of sims) {
    stepSim(ac, dt); setLamps(ac, dt);
    ac.fade = clamp(ac.fade + (ac.gone ? -dt / 2 : dt / 2), 0, 1);
  }
  sims = sims.filter(ac => !ac.gone || ac.fade);
}
function stepTraffic(dt) {
  if (!traffic.count) firstFlights();
  traffic.t += dt * (S.fast ? 4 : 1);
  if (traffic.t >= traffic.next && sims.filter(ac => !ac.gone).length < FLIGHTS) autoFlight();
  moveSims(dt);
}

// ---------- Where the flights come from ----------
// A script loaded after this one can call useFlights() with another source. It needs the same members:
//   list()        the aircraft to draw, made by newAircraft(); `name` replaces the name of the type
//   step(dt, now) moves them, dt in seconds, now in milliseconds
//   clock(now)    seconds, for how long the runway lights stay on
//   caption(ac)   { cls, html }: the line below the type; html has to be escaped
// and may have:
//   short(ac)     the name in the list of aircraft in view. Without it there is no list
//   status()      a message for the top bar
//   title(ac)     the title of the page
//   reminders()   what the menu button points out
//   oneRunway     only the runway of the latest arrival is lit
const simulation = {
  list: () => sims, step: stepTraffic, clock: () => traffic.t,
  caption: ac => ({ cls: ROUTES[ac.route].cls, html: `<b>${ROUTES[ac.route].label}</b>, simulated` }),
  short: ac => ROUTES[ac.route].short,
  reminders: () => S.fast ? ['4\u00d7 speed'] : [],
};
let flights = simulation;
function useFlights(source) { flights = source; sims = []; S.target = null; S.pinned = false; darkRunways(); }

const visible = () => flights.list();
const elevationOf = ac => elOf(ac.P);
const shown = ac => inFront(ac.P);

function stepAircraft(dt, now) {
  flights.step(dt, now);
  stepRunways(dt, now);
  for (const ac of visible()) if (now - ac.trailAt > 1500) { ac.trailAt = now; ac.trail.push([azOf(ac.P), elevationOf(ac)]); if (ac.trail.length > 120) ac.trail.shift(); }
}

// ---------------------------------------------------------------------------
// Camera: a free head. It turns by the shortest rotation, so an aircraft
// passing straight overhead doesn't spin the view, then rolls level again.
// ---------------------------------------------------------------------------
const cam = { f: azEl(240, 1.5), r: null, u: null, fov: 46, mode: 'free', look: null, since: 0, zoom: 52 / 46, base: 52 };
function levelCam() { cam.r = norm(cross(cam.f, [0, 0, 1])); cam.u = cross(cam.r, cam.f); }
levelCam();
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function rotateCam(axis, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  for (const k of ['f', 'r', 'u']) { const v = cam[k], x = cross(axis, v), d = dot(axis, v) * (1 - c); cam[k] = norm([v[0] * c + x[0] * s + axis[0] * d, v[1] * c + x[1] * s + axis[1] * d, v[2] * c + x[2] * s + axis[2] * d]); }
}
function turnTo(dir, k) {
  const ax = cross(cam.f, dir), s = len(ax), ang = Math.atan2(s, dot(cam.f, dir));
  if (s > 1e-7) rotateCam(norm(ax), ang * k);
  else if (dot(cam.f, dir) < 0) rotateCam(cam.u, 0.02);
}
function levelRoll(rate, dt) {
  const h = Math.hypot(cam.f[0], cam.f[1]); if (h < 0.02) return;
  const want = [cam.f[1] / h, -cam.f[0] / h, 0];
  const a = Math.atan2(dot(want, cam.u), dot(want, cam.r));
  rotateCam(cam.f, -a * (1 - Math.exp(-dt * rate * h * h)));
}
// An aircraft that slips behind a hill stays selected for a while, so that you see it come out again
const BEHIND_MS = 25000;
function chooseTarget(now) {
  const all = visible().filter(ac => !ac.gone), cur = all.find(ac => ac.id === S.target);
  if (cur && shown(cur)) S.lostAt = 0; else if (cur && !S.lostAt) S.lostAt = now;
  if (cur && (S.pinned && shown(cur) || S.lostAt && now - S.lostAt < BEHIND_MS)) return cur;
  S.pinned = S.pinned && !!cur && shown(cur); S.lostAt = 0;
  const score = ac => (ac.alt < LANDING_LIGHTS_FT ? 1.6 : 1) / len(ac.P);
  const best = all.filter(shown).sort((a, b) => score(b) - score(a))[0];
  if (cur && shown(cur) && best !== cur && (score(best) < score(cur) * 1.4 || now - cam.since < 6000)) return cur;
  if (best && best.id !== S.target) { S.target = best.id; cam.since = now; }
  if (!best) S.target = null;
  return best || null;
}
// The pictures end below; keep the edge of the screen above that
const lowest = () => (land.pic ? land.pic.bottom_deg : -40) + Math.atan(view.tanY) / DEG + 0.5;
// How wide the view is by itself when following: the aircraft fills about a quarter
const autoFov = ac => { const g = geometry(ac.key); return clamp(Math.max(g.L, g.span) / len(ac.P) / DEG / 0.27, 7, 50); };
function stepCamera(dt, now) {
  const tgt = chooseTarget(now);
  let goal = 52;
  if (cam.mode === 'follow' && tgt) {
    const rate = calm.matches ? 60 : 2.2 + 16 * smooth(0.6, 3.2, (now - cam.since) / 1000);
    turnTo(norm(tgt.P), 1 - Math.exp(-dt * rate));
    goal = autoFov(tgt);
  } else if (cam.look) {
    turnTo(cam.look, calm.matches ? 1 : 1 - Math.exp(-dt * 3));
    if (dot(cam.look, cam.f) > 0.999999) cam.look = null;
  }
  levelRoll(cam.mode === 'follow' ? 1.4 : 7, dt);
  cam.base = goal; goal = clamp(goal / cam.zoom, 1.5, 85);
  cam.fov = Math.exp(mix(Math.log(cam.fov), Math.log(goal), 1 - Math.exp(-dt * (cam.zooming > now ? 12 : expo.on ? 5 : 1.8))));
  if (expo.on && Math.abs(cam.fov / goal - 1) < 0.004) cam.fov = goal;   // settle, so the exposure can start
  const under = lowest() - elOf(cam.f); if (under > 0) rotateCam(cam.r, under * DEG);
  return tgt;
}

// ---------------------------------------------------------------------------
// Lights. Intensities in candela; what the eye gets is illuminance, and how
// bright that looks follows a power law. Stars use the same scale.
// ---------------------------------------------------------------------------
const RED = [1, 0.022, 0.012], GREEN = [0.03, 1, 0.42], WHITE = [1, 0.93, 0.8], XENON = [0.86, 0.93, 1], WARM = [1, 0.85, 0.6], COOL = [0.86, 0.94, 1];
const haze = 0.25;              // needles, halos and visible beams
let zoomGain = 1, airK = 1 / 30000, dim = 1;

function project(W) {
  const z = dot(W, cam.f); if (z < 1) return null;
  return [dot(W, cam.r) / z / view.tanX, dot(W, cam.u) / z / view.tanY, z];
}
// dist in metres lets the landscape hide the light; 0 for the stars, which are painted over instead
function putLight(nx, ny, color, lux, spike, seed, dist) {
  if (lux < 2e-9 || lightN >= LIGHT_MAX) return;
  const amp = 0.62 * Math.pow(lux * zoomGain * 1e6, 0.42) * dim, s = 0.3 + haze * 2.4 * spike;
  let rad = Math.sqrt(7 * Math.max(Math.pow(amp * 0.042 * 2 / 0.0012, 1 / 1.28) - 1, 1));
  if (spike) rad = Math.max(rad, 46 * Math.log(Math.max(amp * 0.00055 * s / 0.0001, 1)));
  rad = clamp(rad, 5, 420) * view.px;
  const mx = 2 * rad / view.w, my = 2 * rad / view.h;
  if (Math.abs(nx) > 1 + mx || Math.abs(ny) > 1 + my) return;
  lightData.set([nx, ny, rad, color[0] * amp, color[1] * amp, color[2] * amp, spike ? s : 0, seed, dist], lightN++ * LIGHT_STRIDE);
}
function flushLights() {
  if (!lightN) return;
  gl.useProgram(prog.light.p); gl.bindVertexArray(vao.light);
  gl.bindBuffer(gl.ARRAY_BUFFER, lightBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, lightData, 0, lightN * LIGHT_STRIDE);
  camUniforms(prog.light.u); landUniforms(prog.light.u);
  gl.uniform2f(prog.light.u.uRes, view.w, view.h); gl.uniform1f(prog.light.u.uPx, view.px);
  gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lightN);
  lightN = 0;
}

// Lamps of one aircraft. Returns the ones that also paint its own skin.
function placeLamps(ac, now) {
  const g = geometry(ac.key), cfg = timing[g.timingId], { r } = g;
  const h = ac.hdg * DEG, p = ac.pitch * DEG, b = ac.roll * DEG;
  const F = [Math.sin(h) * Math.cos(p), Math.cos(h) * Math.cos(p), Math.sin(p)], r0 = [Math.cos(h), -Math.sin(h), 0], u0 = cross(r0, F);
  const R = lin(r0, Math.cos(b), u0, -Math.sin(b)), U = lin(u0, Math.cos(b), r0, Math.sin(b));
  ac.axes = [F, R, U];
  // One clock for all lights of an aircraft: measured cycles as they are, and delayMs counts from the strobes.
  // Only the start differs between aircraft. /lights has a "drift apart" switch instead.
  const t = now + ac.seed * 9000;
  const wing = envelope(cfg.wingtip, t), tail = envelope(cfg.tail, t), bcn = envelope(cfg.beacon, t);
  const skin = [];
  const lamp = (x, y, z, color, cd, pattern, spike = 1) => {
    if (cd * ac.fade < 0.01) return;
    const W = [ac.P[0] + F[0] * x + R[0] * y + U[0] * z, ac.P[1] + F[1] * x + R[1] * y + U[1] * z, ac.P[2] + F[2] * x + R[2] * y + U[2] * z];
    const s = project(W); if (!s) return;
    const d = len(W), lf = -dot(W, F) / d, lr = -dot(W, R) / d, lu = -dot(W, U) / d;
    let k = pattern(lf, lr, lu); if (k <= 0) return;
    // Hidden behind a tube along the body, from x0 back to x1?
    const behind = (x0, x1, yc, zc, rad) => {
      const q = lr * lr + lu * lu, t = -((y - yc) * lr + (z - zc) * lu) / (q || 1), xh = x + t * lf;
      if (t > 0 && xh < x0 && xh > x1) k *= smooth(0.72 * rad, 1.02 * rad, Math.hypot(y - yc + t * lr, z - zc + t * lu));
    };
    if (Math.abs(y) > r * 0.9) behind(g.nose, g.tail, 0, 0, r);
    for (const [ye, ze, xe, l] of g.pods) for (const s of [-1, 1]) behind(xe, xe - l, s * ye, ze, g.er);
    putLight(s[0], s[1], color, cd * k * ac.fade * Math.exp(-d * airK) / (d * d), spike, ac.seed * 40 + x + y, d);
  };
  const at = g.lamps, tips = [at.wingLeft, at.wingRight], ends = [-1, 1];
  const side = s => (lf, lr) => { const a = Math.atan2(s * lr, lf) / DEG; return smooth(-7, 2, a) * (1 - smooth(106, 117, a)) * mix(1, 0.5, smooth(10, 60, a)); };
  const aft = (lf, lr) => smooth(100, 114, Math.abs(Math.atan2(lr, lf) / DEG));
  const all = () => 1;

  lamp(...at.wingLeft, RED, 130, side(-1)); lamp(...at.wingRight, GREEN, 130, side(1));
  if (at.rearLeft && at.rearRight) { lamp(...at.rearLeft, WHITE, 70, aft); lamp(...at.rearRight, WHITE, 70, aft); }
  else lamp(...at.tail, WHITE, 90, aft);
  const strobe = cfg.wingtip.mode === 'classic-flash' ? XENON : COOL;
  tips.forEach(([x, y, z], i) => lamp(x - 0.35, y, z, strobe, 3600 * wing, (lf, lr) => 0.35 + 0.65 * smooth(-0.5, 0.2, ends[i] * lr)));
  lamp(at.tail[0], at.tail[1], at.tail[2] + 0.1, strobe, 2600 * tail, lf => smooth(0.45, -0.15, lf) || 0);
  lamp(...at.beaconBottom, RED, 1000 * bcn, (lf, lr, lu) => smooth(0.13, -0.05, lu));
  lamp(...at.beaconTop, RED, 1000 * bcn, (lf, lr, lu) => smooth(-0.13, 0.05, lu));
  // Landing lights: narrow beam along the flight path plus a little spill
  const lc = g.timingId === '787' ? COOL : WARM, down = (ac.gamma - ac.pitch - 0.8) * DEG, ax = [Math.cos(down), 0, Math.sin(down)];
  const beam = lf => (x, lr, lu) => { const c = clamp(x * ax[0] + lu * ax[2], -1, 1), th = Math.acos(c) / DEG; return th > 88 ? 0 : lf * (Math.exp(-th * th / 46) + 0.012 * Math.exp(-th * th / 700) + 0.0009 * Math.cos(th * DEG)); };
  const small = g.opt.small, lamps = [];
  if (ac.land > 0.01) for (const p of [at.landingLeft, at.landingRight]) if (p) lamps.push([...p, (small ? 60000 : 380000) * ac.land]);
  if (ac.nose > 0.01 && at.nose) for (const s of [-1, 1]) lamps.push([at.nose[0], at.nose[1] + s * 0.28, at.nose[2], (s < 0 ? 330000 : 120000) * ac.nose]);
  for (const [x, y, z, cd] of lamps) { lamp(x, y, z, lc, cd, beam(1)); addBeam(ac, [x, y, z], ax, cd / 380000 * ac.fade, lc); }

  // Weaker in evening light, and on a helicopter, whose lamps all sit close to its small body
  const f = ac.fade * mix(0.1, 1, night) * (g.opt.heli ? 0.08 : 1);
  const by = ([x, y, z], dx, dy, dz) => [x + dx, y + dy, z + dz], [wl, wr] = tips, low = at.beaconBottom;
  skin.push([...by(low, 0, 0, -0.35), RED, 7 * bcn * f], [...by(at.beaconTop, 0, 0, 0.35), RED, 7 * bcn * f],
    [...by(wl, -0.4, -0.5, 0), strobe, 13 * wing * f], [...by(wr, -0.4, 0.5, 0), strobe, 13 * wing * f],
    [...by(at.tail, -0.8, 0, 0.2), strobe, 8 * tail * f],
    [...by(wl, 0.4, -0.2, 0), RED, 0.16 * f], [...by(wr, 0.4, 0.2, 0), GREEN, 0.12 * f],
    [low[0] + g.L * 0.1, 0, low[2] - 1.9, lc, 0.7 * ac.land * f]);
  return skin;
}
function addBeam(ac, o, ax, k, color) {
  if (haze < 0.02 || k < 0.02) return;
  const [F, R, U] = ac.axes, at = t => lin(ac.P, 1, lin(lin(F, o[0] + ax[0] * t, R, o[1]), 1, U, o[2] + ax[2] * t), 1);
  const A = at(0), L = 130, B = at(L), a = project(A), b = project(B), d = len(A); if (!a || !b || d > 9000) return;
  const asp = view.w / view.h, dx = (b[0] - a[0]) * asp, dy = b[1] - a[1], l = Math.hypot(dx, dy); if (l < 0.002) return;
  const w = Math.tan(6.5 * DEG) * L / b[2] / view.tanY * 1.6, nx = -dy / l * w / asp, ny = dx / l * w;
  const c = color.map(v => v * k * haze * 0.065 * Math.exp(-d * airK) * smooth(0.002, 0.03, l) * mix(0.3, 1, night));
  const v = (p, s, t) => [p[0] + nx * s, p[1] + ny * s, t, s, ...c, d];
  for (const q of [v(a, -1, 0), v(a, 1, 0), v(b, 1, 1), v(a, -1, 0), v(b, 1, 1), v(b, -1, 1)]) beamVerts.push(...q);
}

// Faint background stars are invented; they only show when zoomed in
const FAINT = (() => { const r = rng(1234), t = 'bbwwyyor'; return Array.from({ length: 900 }, () => ({ ra: r() * 24, dec: Math.asin(2 * r() - 1) / DEG, mag: 7.6 - 3.2 * Math.pow(r(), 2.2), tint: t[Math.floor(r() * 8)] })); })();

let astro = null, astroAt = -1e9, night = 0, lampsOn = 0;
// Height of the sun in degrees, or null for the real one. Set by the Now, Day, Dusk and Night buttons or by ?sun=-12
let forcedSun = (v => v === null || !Number.isFinite(+v) ? null : +v)(new URLSearchParams(location.search).get('sun'));
function skyState(now, force) {
  if (now - astroAt < 5000 && !force) return;
  astroAt = now; astro = almanac(Date.now());
  const day = daylight(), alt = forcedSun ?? Math.asin(clamp(astro.sun[2], -1, 1)) / DEG;
  night = smooth(2, 10, -alt);              // 0 evening picture, 1 night picture
  astro.glow = smooth(0, 5, -alt) * (1 - smooth(8, 16, -alt));
  lampsOn = smooth(1, 5.5, -alt);
  // The light in the pictures comes from one direction, so the sun sets there whatever the season
  astro.sunDir = azEl(PICTURE_LIGHT.sunAz, Math.min(PICTURE_LIGHT.sunEl, alt));
  // The evening picture keeps its sunlight until it fades into the night one, and so do the aircraft
  astro.meshSun = azEl(PICTURE_LIGHT.sunAz, PICTURE_LIGHT.sunEl);
  if (day) astro.sunDir = astro.meshSun = azEl(DAY_LIGHT.sunAz, DAY_LIGHT.sunEl);
  astro.sunK = Math.pow(1 - night, 3);
  astro.stars = STARS.concat(FAINT).map(s => ({ d: eqToDir(s.ra * 15, s.dec, astro.lst), lux: 2.54e-6 * Math.pow(10, -0.4 * s.mag), c: TINT[s.tint], seed: s.ra * 7 }));
  for (const p of astro.planets) astro.stars.push({ d: p.d, lux: 2.54e-6 * Math.pow(10, -0.4 * p.mag), c: TINT[PLANET_TINT[p.name]], seed: 0, steady: true });
  astro.galN = eqToDir(192.86, 27.13, astro.lst); astro.galC = eqToDir(266.4, -28.94, astro.lst);
  astro.moonK = day ? 0 : smooth(-1, 6, Math.asin(astro.moon[2]) / DEG) * astro.phase;
  astro.starK = smooth(4, 12, -alt) * (1 - 0.35 * astro.moonK) * 0.85;
}

function skyUniforms(u) {
  const { dusk, night: dark } = PICTURE_LIGHT.hazeLight;
  gl.uniform3fv(u.uSun, astro.sunDir); gl.uniform3fv(u.uMoon, astro.moon);
  gl.uniform1f(u.uNight, night); gl.uniform1f(u.uGlow, astro.glow); gl.uniform1f(u.uMoonK, astro.moonK);
  gl.uniform1f(u.uDay, daylight() ? 1 : 0);
  gl.uniform3fv(u.uHazeLight, daylight() ? DAY_LIGHT.hazeLight : dusk.map((v, i) => mix(v, dark[i], night)));
}
function camUniforms(u) {
  gl.uniform3fv(u.uF, cam.f); gl.uniform3fv(u.uR, cam.r); gl.uniform3fv(u.uU, cam.u); gl.uniform2f(u.uTan, view.tanX, view.tanY);
}
function drawMesh(ac, skin, W, H) {
  const g = geometry(ac.key), d = len(ac.P), size = Math.max(g.L, g.span), px = size / d / view.tanY * H / 2;
  // By day a distant aircraft is a small dark or bright shape, at night only its lamps show
  const vis = smooth(mix(1.5, 5, night), mix(6, 16, night), px / view.dpr) * ac.fade;
  if (vis < 0.01 || dot(ac.P, cam.f) < size) return;
  const m = meshFor(ac.key), { p, u } = prog.mesh, [F, R, U] = ac.axes;
  gl.useProgram(p); gl.bindVertexArray(m.va); camUniforms(u); skyUniforms(u); landUniforms(u);
  gl.uniform3fv(u.uPos, ac.P); gl.uniform3fv(u.uBF, F); gl.uniform3fv(u.uBR, R); gl.uniform3fv(u.uBU, U);
  const z = dot(ac.P, cam.f), body = v => gl.uniform3f(v[0], dot(v[1], F), dot(v[1], R), dot(v[1], U));
  gl.uniform2f(u.uNF, Math.max(1, z - size), z + size);
  gl.uniform3f(u.uUpB, F[2], R[2], U[2]); body([u.uMoonB, astro.moon]); body([u.uSunB, astro.meshSun]);
  const line = ac.tailOf;
  gl.uniform3fv(u.uFin, LIVERY[line] || [0.6, 0.62, 0.65]); gl.uniform1f(u.uSwiss, line === 'SWR' ? 1 : line === 'UAE' ? 2 : 0);
  const led = ['787', 'a350', 'a220'].includes(g.timingId);
  gl.uniform3fv(u.uCabin, (led ? [0.62, 0.55, 0.5] : [0.8, 0.6, 0.38]).map(v => v * (g.opt.heli ? 0 : mix(0.25, 0.75, night))));
  gl.uniform3f(u.uWin, 0, g.model?.geo.windows ? -9 : g.r * 0.22 * g.tall, g.opt.decks === 2 ? g.r * 0.72 * g.tall : -9);
  gl.uniform1f(u.uRad, g.r); gl.uniform1f(u.uT, Math.exp(-d * airK)); gl.uniform1f(u.uFade, vis);
  gl.uniform1f(u.uSunK, astro.sunK); gl.uniform1f(u.uLogo, 0.10 * ac.land);
  const P = new Float32Array(24), C = new Float32Array(24);
  skin.forEach(([x, y, zz, c, k], i) => { P.set([x, y, zz], i * 3); C.set(c.map(v => v * k), i * 3); });
  gl.uniform3fv(u.uLP, P); gl.uniform3fv(u.uLC, C);
  gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1f(u.uModel, m.indexed ? 1 : 0);
  if (m.indexed) gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0); else gl.drawArrays(gl.TRIANGLES, 0, m.n);
}
function drawGround(which, now, b = land[which], gain = 1) {
  if (!b || lampsOn <= 0 || (which === 'glints' && !streetLamps)) return;
  const { p, u } = prog[which === 'glints' ? which : 'lamps']; gl.useProgram(p); gl.bindVertexArray(b.va); camUniforms(u);
  landUniforms(u);
  gl.uniform2f(u.uRes, view.w, view.h); gl.uniform1f(u.uPx, view.px); gl.uniform1f(u.uGain, Math.min(zoomGain, 3) * gain);
  gl.uniform1f(u.uAirK, airK); gl.uniform1f(u.uOn, lampsOn); gl.uniform1f(u.uTime, now / 1000 % 3600); gl.uniform1f(u.uWaves, waves ? 1 : 0);
  if (which === 'runway') gl.drawArrays(gl.POINTS, 0, b.n);
  else if (which === 'lamps') gl.drawArrays(gl.POINTS, streetLamps ? 0 : b.n - 1, streetLamps ? b.n : 1);   // the last one is the warning light
  else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n);
}

function draw(now) {
  resize();
  const { w, h } = view;
  view.tanY = Math.tan(cam.fov * DEG / 2); view.tanX = view.tanY * w / h;
  if (w < h) { const k = Math.min(1.35, Math.sqrt(h / w)); view.tanX *= k; view.tanY *= k; }
  zoomGain = clamp(52 / cam.fov, 1, 5);
  skyState(now);
  airK = 1 / (1000 * (daylight() ? DAY_LIGHT.hazeKm : mix(PICTURE_LIGHT.hazeKm.dusk, PICTURE_LIGHT.hazeKm.night, night)));
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.ms); gl.viewport(0, 0, w, h);
  gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  bindLand();
  gl.useProgram(prog.sky.p); gl.bindVertexArray(vao.sky); camUniforms(prog.sky.u); skyUniforms(prog.sky.u);
  gl.uniform3fv(prog.sky.u.uGalN, astro.galN); gl.uniform3fv(prog.sky.u.uGalC, astro.galC); gl.uniform3fv(prog.sky.u.uRealSun, astro.sun);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.enable(gl.BLEND);

  dim = 1;
  if (astro.starK > 0.01) for (const s of astro.stars) {
    const s2 = s.d[2]; if (s2 < 0.01) continue;
    const q = project(s.d.map(v => v * 1000)); if (!q) continue;
    const twk = s.steady || !waves ? 1 : 1 + 0.35 * Math.exp(-Math.asin(s2) / DEG / 22) * Math.sin(now * 0.011 + s.seed) * Math.sin(now * 0.0063 + s.seed * 3);
    putLight(q[0], q[1], s.c, s.lux * astro.starK * twk * Math.exp(-(0.25 + haze) / Math.max(s2, 0.05)), 0, 0, 0);
  }
  flushLights();

  // The landscape goes over the stars, its transparent sky leaves them
  if (landDrawn()) {
    const { p, u } = prog.land; gl.useProgram(p); gl.bindVertexArray(vao.land); camUniforms(u); skyUniforms(u); landUniforms(u);
    gl.uniform1f(u.uTime, now / 1000 % 3600); gl.uniform1f(u.uAirK, airK); gl.uniform1f(u.uWaves, waves ? 1 : 0);
    gl.uniform1i(u.uStreet, 4); gl.uniform1f(u.uTown, streetLamps ? lampsOn * night : 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.blendFunc(gl.ONE, gl.ONE); drawGround('glints', now); drawGround('lamps', now);
    // Turned down at night, as on a real airport, and in a wide view, where the lamps lie on top of each other
    const gain = mix(1, 1 / 6, night) * Math.min(1, 5 / cam.fov) ** 2;
    for (const name in RUNWAYS) if (runwayOn[name]) drawGround('runway', now, land.runways[name], gain * runwayOn[name]);
  }

  // Far to near: each airframe hides what is behind it, then its lamps go on top.
  // In evening light the eye is less sensitive, so lamps look weaker.
  dim = daylight() ? 0.15 : mix(0.4, 1, night);
  beamVerts = [];
  for (const ac of visible().sort((a, b) => len(b.P) - len(a.P))) {
    const skin = placeLamps(ac, now), n = lightN; lightN = 0;
    drawMesh(ac, skin, w, h);
    lightN = n; flushLights();
  }
  if (beamVerts.length) {
    const { p, u } = prog.beam;
    gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(p); gl.bindVertexArray(vao.beam); camUniforms(u); landUniforms(u); gl.uniform2f(u.uRes, w, h);
    gl.bindBuffer(gl.ARRAY_BUFFER, beamBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(beamVerts), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, beamVerts.length / 8);
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.fb);
  gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  const shown = expo.on ? expose(now) : target.tex;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(prog.post.p); gl.bindVertexArray(vao.post); gl.bindTexture(gl.TEXTURE_2D, shown);
  gl.uniform1f(prog.post.u.uSeed, (now * 0.001) % 1);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------
const COMPASS = ['north', 'north-north-east', 'north-east', 'east-north-east', 'east', 'east-south-east', 'south-east', 'south-south-east',
  'south', 'south-south-west', 'south-west', 'west-south-west', 'west', 'west-north-west', 'north-west', 'north-north-west'];
const compass = az => COMPASS[Math.round(az / 22.5) % 16];
const compassShort = az => compass(az).split('-').map(w => w[0].toUpperCase()).join('');
const nameOf = ac => ac.name || SHAPES[ac.key][1];
const altText = ft => ft >= 10000 ? 'FL' + String(Math.round(ft / 100)).padStart(3, '0') : (Math.round(ft / 50) * 50).toLocaleString('en') + ' ft';

// Closest approach if it keeps flying straight on; '' when it is already leaving
function passText(ac) {
  const v = velocityOf(ac), s2 = dot(v, v); if (s2 < 100) return '';
  const t = -dot(ac.P, v) / s2; if (t < 5 || t > 600) return '';
  const p = lin(ac.P, 1, v, t), s = Math.round(t / 5) * 5; if (p[2] < 150) return '';
  return `<div class="where">Closest in about ${s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + s % 60 + ' s' : '')}: ${(len(p) / NM).toFixed(1)} nm away, ${Math.round(elOf(p))}° up</div>`;
}
function velocityOf(ac) { const g = ac.gs * KT, h = ac.hdg * DEG; return [Math.sin(h) * g, Math.cos(h) * g, ac.vr * FT / 60]; }


let captionHTML = '', othersHTML = '', typeShownFor = null;
function writeWords(tgt) {
  let html = '';
  if (tgt && tgt.id !== typeShownFor) { typeShownFor = tgt.id; $('simType').value = tgt.key; }   // otherwise choosing the type already shown does nothing
  if (tgt) {
    const t = TYPE_BY_ID[timingOf(tgt.key)], az = azOf(tgt.P), el = Math.round(elevationOf(tgt));
    const { cls, html: line } = flights.caption(tgt);
    const trend = tgt.vr > 250 ? ' climbing' : tgt.vr < -250 ? ' descending' : '';
    const arrow = trend && ` <span role="img" aria-label="${trend.trim()}">${tgt.vr > 0 ? '\u2191' : '\u2193'}</span>`;
    const place = el < 0 ? `${-el}° below eye level` : `${el}° up`;
    const facts = phone.matches ? `${tgt.down ? 'On the runway' : altText(tgt.alt) + arrow} · ${(len(tgt.P) / NM).toFixed(1)} nm · ${compassShort(az)}, ${el < 0 ? `${-el}° down` : `${el}° up`}`
      : `${tgt.down ? 'On the runway' : altText(tgt.alt) + trend}, ${(len(tgt.P) / NM).toFixed(1)} nm away, ${place} in the ${compass(az)}`;
    const where = `<div class="where">${facts}</div>` + (shown(tgt) ? passText(tgt) : '<div class="where">Out of sight behind the landscape</div>');
    html = `<h1>${esc(nameOf(tgt))}</h1><div class="flight ${cls}">${line}</div>${where}<div class="evidence">${STATUS_TEXT[t.status]}</div>`;
  }
  if (html !== captionHTML) $('caption').innerHTML = captionHTML = html;
  const timing = tgt ? `${nameOf(tgt)}: ${STATUS_TEXT[TYPE_BY_ID[timingOf(tgt.key)].status].toLowerCase()}.` : '';
  if ($('timing').textContent !== timing) $('timing').textContent = timing;
  markMenu();

  const list = !flights.short ? [] : visible().filter(ac => !ac.gone && shown(ac)).sort((a, b) => len(a.P) - len(b.P)).slice(0, 7);
  const oh = list.length < 2 ? '' : list.map(ac => `<li><button type="button" data-id="${esc(ac.id)}" aria-pressed="${ac.id === S.target}"><b>${esc(flights.short(ac))}</b> ${esc(nameOf(ac))}, ${(len(ac.P) / NM).toFixed(1)} nm</button></li>`).join('');
  if (oh !== othersHTML) {
    const f = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.id;
    $('others').innerHTML = othersHTML = oh;
    if (f) { const b = [...$('others').querySelectorAll('button')].find(x => x.dataset.id === f); if (b) b.focus(); }
  }

  const msg = [land.state === 'loading' ? 'Loading the landscape' : land.state === 'failed' ? 'The landscape could not be loaded. Reload to try again.' : '',
    flights.status ? flights.status() : '',
    expo.on ? `Exposing, ${Math.round((performance.now() - expo.since) / 1000)} s` : ''].filter(Boolean).join('. ');
  if ($('feed').textContent !== msg) $('feed').textContent = msg;
  document.title = flights.title && tgt && flights.title(tgt) || 'Loorenkopf tower view';
}

// ---------------------------------------------------------------------------
// Labels in the sky and the all-sky strip (south in the middle)
// ---------------------------------------------------------------------------
const overlay = $('overlay'), octx = overlay.getContext('2d'), strip = $('strip'), sctx = strip.getContext('2d');
let mouse = null;
function fit(c) {
  const d = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, c.clientWidth, c.clientHeight);
  return [c.clientWidth, c.clientHeight];
}
const FONT = "500 13px Archivo, 'Arial Narrow', sans-serif";
function screenOf(ac) { const s = project(ac.P); return s && Math.abs(s[0]) < 1 && Math.abs(s[1]) < 1 ? [(s[0] + 1) / 2 * canvas.clientWidth, (1 - s[1]) / 2 * canvas.clientHeight] : null; }
function nearestTo(x, y, reach = 44) {
  let best = null, bd = reach;
  for (const ac of visible()) { if (!shown(ac)) continue; const p = screenOf(ac); if (!p) continue; const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = ac; } }
  return best;
}
let namesOn = false, streetLamps = true, waves = true;
function drawNames() {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const at = d => { if (elOf(d) < skylineAt(azOf(d))) return null; const s = project(d.map(v => v * 1000)); return s && Math.abs(s[0]) < 1.1 && Math.abs(s[1]) < 1.1 ? [(s[0] + 1) / 2 * W, (1 - s[1]) / 2 * H] : null; };
  const dark = astro.starK > 0.15;   // no names for stars that can't be seen yet
  octx.strokeStyle = 'rgba(150,185,205,0.24)'; octx.lineWidth = 1;
  if (dark) for (const l of STAR_LINES) for (let i = 0; i + 1 < l.length; i++) {
    const a = at(astro.stars[l[i]].d), b = at(astro.stars[l[i + 1]].d); if (!a || !b) continue;
    const n = Math.hypot(b[0] - a[0], b[1] - a[1]); if (n < 20) continue;
    const ux = (b[0] - a[0]) / n * 7, uy = (b[1] - a[1]) / n * 7;
    octx.beginPath(); octx.moveTo(a[0] + ux, a[1] + uy); octx.lineTo(b[0] - ux, b[1] - uy); octx.stroke();
  }
  octx.textAlign = 'left'; octx.shadowColor = '#04070d'; octx.shadowBlur = 5;
  const tag = (d, name, color) => { const p = at(d); if (p) { octx.fillStyle = color; octx.fillText(name, p[0] + 10, p[1] + 4); } };
  if (dark) STARS.forEach((s, i) => { if (STAR_NAMES[s.ra]) tag(astro.stars[i].d, STAR_NAMES[s.ra], 'rgba(163,182,192,0.8)'); });
  if (dark) for (const p of astro.planets) tag(p.d, p.name, '#ffdca8');
  if (!daylight()) tag(astro.moon, 'Moon', '#ffdca8');
  octx.shadowBlur = 0; octx.textAlign = 'center';
}
function drawLabels(tgt) {
  fit(overlay); octx.font = FONT; octx.textAlign = 'center';
  if (namesOn) drawNames();
  const hover = mouse && nearestTo(mouse[0], mouse[1]);
  canvas.classList.toggle('pointing', !!hover);
  for (const ac of visible()) {
    if (ac === tgt && ac !== hover || !shown(ac)) continue;
    const p = screenOf(ac); if (!p) continue;
    const size = Math.max(SHAPES[ac.key][2], SHAPES[ac.key][3]) / len(ac.P) / view.tanY * canvas.clientHeight / 4;
    octx.fillStyle = ac === hover ? '#ffdca8' : 'rgba(230,238,242,0.9)';
    octx.shadowColor = '#04070d'; octx.shadowBlur = 6;
    octx.fillText(nameOf(ac), p[0], p[1] + Math.max(24, size + 18));
    octx.shadowBlur = 0;
  }
}
const stripX = (az, w) => az / 360 * w;
function drawStrip(tgt) {
  const [w, h] = fit(strip); if (!w) return;
  const base = h - 18, yOf = el => base - clamp(el, 0, 90) / 90 * (base - 3), c = sctx;
  const grad = c.createLinearGradient(0, 0, 0, base); grad.addColorStop(0, 'rgba(120,160,190,0.05)'); grad.addColorStop(1, 'rgba(120,160,190,0.17)');
  c.fillStyle = grad; c.fillRect(0, 0, w, base);
  c.fillStyle = 'rgba(4,7,13,0.9)'; c.beginPath(); c.moveTo(0, base);
  for (let x = 0; x <= w; x += 3) c.lineTo(x, yOf(skylineAt(x / w * 360))); c.lineTo(w, base); c.fill();
  c.font = FONT; c.textAlign = 'center';
  for (const [az, t] of [[45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW']]) {
    c.fillStyle = 'rgba(174,201,214,0.28)'; c.fillRect(stripX(az, w), base, 1, 4);
    c.fillStyle = '#a3b6c0'; c.fillText(t, stripX(az, w), h - 2);
  }
  c.fillStyle = '#a3b6c0'; c.textAlign = 'left'; c.fillText('N', 0, h - 2); c.textAlign = 'right'; c.fillText('N', w, h - 2);
  // What the main view covers
  c.strokeStyle = 'rgba(255,220,168,0.7)'; c.lineWidth = 1.2; c.beginPath();
  let last = null;
  const edge = (a, b) => { const d = norm(lin(lin(cam.f, 1, cam.r, a * view.tanX), 1, cam.u, b * view.tanY)), x = stripX(azOf(d), w), y = yOf(elOf(d)); if (last !== null && Math.abs(x - last) < w / 2) c.lineTo(x, y); else c.moveTo(x, y); last = x; };
  for (let i = -1; i <= 1; i += 0.1) edge(i, 1); for (let i = 1; i >= -1; i -= 0.1) edge(1, i);
  for (let i = 1; i >= -1; i -= 0.1) edge(i, -1); for (let i = -1; i <= 1.001; i += 0.1) edge(-1, i);
  c.stroke();
  for (const ac of visible()) {
    const col = ac === tgt ? '#ffdca8' : '#e6eef2';
    c.globalAlpha = 0.45 * ac.fade; c.strokeStyle = col; c.lineWidth = 1.2; c.beginPath(); let lx = null;
    for (const [az, el] of ac.trail) { const x = stripX(az, w); if (lx !== null && Math.abs(x - lx) < w / 3) c.lineTo(x, yOf(el)); else c.moveTo(x, yOf(el)); lx = x; }
    c.stroke(); c.globalAlpha = ac.fade * (shown(ac) ? 1 : 0.3); c.fillStyle = col;
    c.beginPath(); c.arc(stripX(azOf(ac.P), w), yOf(elevationOf(ac)), (ac === tgt ? 3.6 : 2.6) * (phone.matches ? 1.5 : 1), 0, 7); c.fill(); c.globalAlpha = 1;
  }
}

// ---------------------------------------------------------------------------
// Looking around
// ---------------------------------------------------------------------------
// Leaving an aircraft keeps the view as wide as it is
function setMode(m) { if (m === 'free' && cam.mode === 'follow') { cam.base = 52; cam.zoom = 52 / cam.fov; } cam.mode = m; if (m === 'follow') { if (expo.on) setExposure(false); cam.since = performance.now(); cam.look = null; } $('followBtn').setAttribute('aria-pressed', String(m === 'follow')); }
// With `least`, the view stays as narrow as it is, but at least that much zoomed in
function follow(id, least) {
  const ac = least !== undefined && visible().find(a => a.id === id);
  if (ac) cam.base = autoFov(ac);
  S.target = id; S.pinned = true; cam.zoom = ac ? Math.max(least, cam.base / cam.fov) : 1; setMode('follow');
}
function lookAt(az, el, fov = 52) { setMode('free'); cam.zoom = 52 / fov; cam.look = azEl(az, el); }
$('followBtn').onclick = () => { S.pinned = false; cam.zoom = 1; setMode('follow'); };
document.querySelectorAll('[data-look]').forEach(b => { b.onclick = () => lookAt(...b.dataset.look.split(',').map(Number)); });
$('others').onclick = e => { const b = e.target.closest('button'); if (b) follow(b.dataset.id); };
strip.onclick = e => {
  const r = strip.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, base = r.height - 18;
  let hit = null, bd = phone.matches ? 26 : 16;
  for (const ac of visible()) { const d = Math.hypot(stripX(azOf(ac.P), r.width) - x, base - clamp(elevationOf(ac), 0, 90) / 90 * (base - 3) - y); if (d < bd) { bd = d; hit = ac; } }
  if (hit) follow(hit.id); else lookAt(x / r.width * 360, clamp((base - y) / (base - 3) * 90, 0, 85));
};
const touches = new Map(); let moved = 0, pinch = 0, pinched = false;
canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); if (touches.size === 1) { moved = 0; pinched = false; } pinch = 0; });
canvas.addEventListener('pointermove', e => {
  mouse = e.pointerType === 'mouse' ? [e.clientX, e.clientY] : null;
  const p = touches.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p[0], dy = e.clientY - p[1]; touches.set(e.pointerId, [e.clientX, e.clientY]);
  moved += Math.abs(dx) + Math.abs(dy);
  if (touches.size === 2) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoomBy(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; pinched = true; return;
  }
  if (moved < 6 || touches.size > 1 || pinched) return;   // the last finger of a pinch does not drag
  if (cam.mode === 'follow') setMode('free');
  canvas.classList.add('dragging'); cam.look = null;
  const k = 2 * view.tanY / canvas.clientHeight, el = elOf(cam.f);
  rotateCam([0, 0, 1], dx * k / Math.max(Math.cos(el * DEG), 0.15));
  rotateCam(cam.r, clamp(el + dy * k / DEG, Math.min(lowest(), el), 88.5) * DEG - el * DEG);
});
const lift = e => {
  if (touches.has(e.pointerId) && touches.size === 1 && moved < 6 && e.type === 'pointerup') {
    const ac = nearestTo(e.clientX, e.clientY, e.pointerType === 'mouse' ? 44 : 60); if (ac) follow(ac.id, 1);
  }
  touches.delete(e.pointerId); pinch = 0; if (!touches.size) canvas.classList.remove('dragging');
};
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('pointerleave', () => { mouse = null; });
// Zooming in on an aircraft follows it, otherwise it flies out of the narrow view
function zoomBy(k, x, y) {
  const ac = k > 1 && x !== undefined && cam.mode === 'free' && !expo.on && nearestTo(x, y, 60);
  if (ac) follow(ac.id, 0);
  if (cam.mode === 'follow') S.pinned = true;
  cam.zoom = clamp(cam.zoom * k, cam.base / 85, cam.base / 1.5); cam.zooming = performance.now() + 400;
}
canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX, e.clientY); }, { passive: false });

// ---------- Flights ----------
const pressed = (id, on) => $(id).setAttribute('aria-pressed', String(on));
$('simType').innerHTML = SIM_KEYS.map(k => `<option value="${k}">${SHAPES[k][1]}</option>`).join('');
$('simRoute').innerHTML = Object.entries(ROUTES).map(([k, r]) => `<option value="${k}">${r.label}</option>`).join('');
// A chosen type changes the followed aircraft at once, "Add flight" sends another one
function setType(key) { const ac = sims.find(a => a.id === S.target); if (ac) { ac.key = key; ac.tailOf = SIM_TAIL[key]; } }
$('simType').onchange = e => setType(e.target.value);
$('simAdd').onclick = () => { follow(addFlight($('simType').value, $('simRoute').value).id); };
$('simFast').onclick = () => { S.fast = !S.fast; pressed('simFast', S.fast); };

// ---------- Time of day ----------
const timeButtons = [...document.querySelectorAll('#times button')], sunOf = b => b.dataset.sun === '' ? null : +b.dataset.sun;
function setSun(height) {
  forcedSun = height;
  for (const b of timeButtons) b.setAttribute('aria-pressed', String(sunOf(b) === height));
  skyState(performance.now(), true); dropExposure();
  if (dayOn() && land.state === 'complete') loadDay();   // before that, loadLand() does it at its end
}
$('times').onclick = e => { const b = e.target.closest('button'); if (b) setSun(sunOf(b)); };
setSun(forcedSun);

// ---------- View options ----------
function setNames(on) { namesOn = on; pressed('namesBtn', on); }
function setStreetLamps(on) { streetLamps = on; pressed('lampsBtn', on); dropExposure(); }
function setWaves(on) { waves = on; pressed('wavesBtn', on); dropExposure(); }
function setExposure(on) {
  expo.on = on; pressed('expoBtn', on);
  if (on) { if (cam.mode === 'follow') { setMode('free'); cam.zoom = 1; } expo.f = null; } else dropExposure();
}
let snap = false;
function savePicture() {
  snap = false;
  canvas.toBlob(b => {
    if (!b) return;
    const a = document.createElement('a'); a.href = URL.createObjectURL(b);
    a.download = `tower-view-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}
$('namesBtn').onclick = () => setNames(!namesOn);
$('lampsBtn').onclick = () => setStreetLamps(!streetLamps);
$('wavesBtn').onclick = () => setWaves(!waves);
$('expoBtn').onclick = () => setExposure(!expo.on);
$('saveBtn').onclick = () => { snap = true; };
$('soundBtn').onclick = () => setSound(!audio.on);
$('fullBtn').hidden = !document.documentElement.requestFullscreen;
$('fullBtn').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); };
document.addEventListener('fullscreenchange', () => pressed('fullBtn', !!document.fullscreenElement));

// Engine noise, invented but placed physically: you hear an aircraft from where
// it was when the sound left it, so the noise trails behind the lights.
const audio = { on: false, ctx: null, voices: [] };
function setSound(on) {
  audio.on = on; pressed('soundBtn', on);
  if (on && !audio.ctx) {
    const c = audio.ctx = new AudioContext(), buf = c.createBuffer(1, c.sampleRate * 4, c.sampleRate), x = buf.getChannelData(0);
    let low = 0; for (let i = 0; i < x.length; i++) { const w = Math.random() * 2 - 1; low = low * 0.96 + w * 0.04; x[i] = low * 3 + w * 0.25; }
    for (let i = 0; i < 3; i++) {
      const src = c.createBufferSource(), lp = c.createBiquadFilter(), whine = c.createBiquadFilter(), wg = c.createGain(), g = c.createGain(), pan = c.createStereoPanner();
      src.buffer = buf; src.loop = true; lp.type = 'lowpass'; whine.type = 'bandpass'; whine.Q.value = 14; g.gain.value = 0; wg.gain.value = 0;
      src.connect(lp).connect(g); src.connect(whine).connect(wg).connect(g); g.connect(pan).connect(c.destination); src.start(0, i * 1.3);
      audio.voices.push({ src, lp, whine, wg, g, pan });
    }
  }
  if (audio.ctx) on ? audio.ctx.resume() : audio.ctx.suspend();
}
function stepSound() {
  if (!audio.on) return;
  const list = visible().filter(ac => len(ac.P) < 14000).sort((a, b) => len(a.P) - len(b.P)), T = audio.ctx.currentTime;
  audio.voices.forEach((v, i) => {
    const ac = list[i], set = (p, x) => p.setTargetAtTime(x, T, 0.25);
    if (!ac) { set(v.g.gain, 0); return; }
    const vel = velocityOf(ac); let p = ac.P;
    for (let k = 0; k < 4; k++) p = lin(ac.P, 1, vel, -len(p) / 335);
    const d = len(p), dir = norm(p), doppler = clamp(1 / (1 + dot(vel, dir) / 335), 0.6, 2.2), power = ac.vr > 500 ? 1 : ac.vr < -200 ? 0.4 : 0.6;
    set(v.g.gain, clamp(power * Math.pow(900 / Math.max(d, 300), 1.25), 0, 1) * 0.7 * ac.fade);
    set(v.lp.frequency, 160 + 3200 * Math.exp(-d / 1900)); set(v.whine.frequency, 1050 * doppler);
    set(v.wg.gain, 0.5 * Math.exp(-d / 1300) * smooth(-0.4, 0.8, -dot(norm(vel), dir)));
    set(v.src.playbackRate, doppler); set(v.pan.pan, clamp(dot(dir, cam.r), -1, 1) * 0.8);
  });
}

function pan(dx, dy) {
  setMode('free'); if (cam.look === null) cam.look = cam.f;
  const s = Math.min(cam.fov, 52) * 0.16, el = clamp(elOf(cam.look) + dy * s, Math.min(lowest(), 0), 88);
  cam.look = azEl(azOf(cam.look) + dx * s / Math.max(Math.cos(el * DEG), 0.2), el);
}
const KEYS = {
  ArrowLeft: () => pan(-1, 0), ArrowRight: () => pan(1, 0), ArrowUp: () => pan(0, 1), ArrowDown: () => pan(0, -1), '+': () => zoomBy(1.25), '=': () => zoomBy(1.25), '-': () => zoomBy(0.8),
  f: () => $('followBtn').click(), n: () => setNames(!namesOn), d: () => { if (land.dayFiles) setSun(dayOn() ? null : DAY_LIGHT.sunEl); }, t: () => setStreetLamps(!streetLamps), w: () => setWaves(!waves), l: () => setExposure(!expo.on), m: () => setSound(!audio.on), s: () => { snap = true; },
};
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest && e.target.closest('input, select')) return;
  const k = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) { e.preventDefault(); k(); }
});

// ---------- Phone layout ----------
// The same elements in both layouts: on a phone they move into the menu, otherwise back.
const phone = matchMedia('(max-width: 760px), (max-height: 500px)');   // as in the style sheet
const MENU_ITEMS = [['places', 'menuLook'], ['times', 'menuTime'], ['flights', 'menuFlights'], ['optGroup', 'menuView'], ['credit', 'menuInfo']].map(([id, slot]) => {
  const el = $(id), place = document.createComment(id); el.before(place); return { el, place, slot: $(slot) };
});
function openMenu(open) { $('menu').hidden = !open; $('menu').scrollTop = 0; $('menuBtn').setAttribute('aria-expanded', String(open)); }
function layout() {
  openMenu(false);
  for (const m of MENU_ITEMS) if (phone.matches) m.slot.append(m.el); else m.place.after(m.el);
}
function markMenu() {   // the button lights up while something in the menu is easily forgotten
  const on = [audio.on && 'sound', expo.on && 'long exposure', ...(flights.reminders ? flights.reminders() : [])].filter(Boolean), label = on.length ? `Menu, on: ${on.join(', ')}` : 'Menu';
  $('menuBtn').classList.toggle('lit', on.length > 0);
  if ($('menuBtn').getAttribute('aria-label') !== label) $('menuBtn').setAttribute('aria-label', label);
}
$('menuBtn').onclick = () => openMenu($('menu').hidden);
$('menu').addEventListener('click', e => {   // what changes the view closes the menu, switches keep it open
  if (!e.target.closest('#places button, #times button, #saveBtn, #simAdd')) return;
  openMenu(false); if (e.detail === 0) $('menuBtn').focus();
});
let dropClick = false;
addEventListener('pointerdown', e => {   // a tap outside only closes the menu
  dropClick = false;
  if ($('menu').hidden || e.target.closest('#menu, #menuBtn')) return;
  dropClick = true; openMenu(false); wake(); e.stopPropagation();
}, true);
addEventListener('click', e => { if (dropClick && e.detail) { e.stopPropagation(); e.preventDefault(); } dropClick = false; }, true);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('menu').hidden) { openMenu(false); $('menuBtn').focus(); } });
phone.addEventListener('change', layout);
layout();
// The short credit line stays for six seconds once the landscape is there; the full text is in the menu
function endStartCredit() { if (land.state === 'loading') setTimeout(endStartCredit, 500); else setTimeout(() => $('startCredit').classList.add('gone'), 6000); }

// Controls fade out when nothing is touched, so only the view is left
let idleAt = 0;
const wake = () => { idleAt = performance.now() + 6000; document.body.classList.remove('idle'); };
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'focusin']) addEventListener(ev, wake, { passive: true });
wake();
addEventListener('pointerup', e => { const b = e.target.closest && e.target.closest('button'); if (b) setTimeout(() => b.blur(), 0); });

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------
let lastFrame = 0, lastWords = 0, slow = 0, lastDraw = { t: 0, f: [0, 0, 0], fov: 0, key: '' };
// Redrawing is what costs, whatever is in the picture. So draw only when something in it has changed.
const onScreen = (P, edge = 1) => { const s = project(P); return !!s && Math.abs(s[0]) < edge && Math.abs(s[1]) < edge; };
function lakeInView() {
  if (!land.water) return false;
  for (let y = -0.95; y < 1; y += 0.19) for (let x = -0.95; x < 1; x += 0.19) {
    const d = norm(cam.f.map((v, k) => v + cam.r[k] * x * view.tanX + cam.u[k] * y * view.tanY)), i = distIndex(azOf(d), elOf(d));
    if (i >= 0 && land.water[i]) return true;
  }
  return false;
}
// The warning light in steps, so that each flash takes a handful of pictures (see the lamps shader)
const flashStep = now => lampsOn > 0 && onScreen(azEl(TV_MAST.az, TV_MAST.el).map(v => v * TV_MAST.d)) ? Math.round(4 * smooth(-0.3, 0.3, Math.sin(now / 2500 * 2 * Math.PI))) : 0;
const stillKey = now => [flashStep(now), ...Object.values(runwayOn), land.state, modelsLoaded, streetLamps, waves, daylight(), night, lampsOn, canvas.clientWidth, canvas.clientHeight].join();
// Can any part of it be seen? Its middle may already be behind a hill, or past the edge of the screen
function partlyVisible(ac) {
  const g = geometry(ac.key), d = len(ac.P), size = Math.max(g.L, g.span);
  if (!onScreen(ac.P, Math.max(d < 3000 ? 2 : 1.1, 1 + size / d / view.tanY))) return false;
  const s = size / 2 + d * (land.dw ? 3 * Math.PI / land.dw : 0);   // plus the soft edge of the landscape
  return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([x, y]) => inFront(lin(ac.P, 1, lin(cam.r, x * s, cam.u, y * s), 1)));
}
function needsDrawing(now) {
  if (snap || expo.on || touches.size || cam.zooming > now) return true;
  const age = now - lastDraw.t, plane = visible().some(partlyVisible);
  if (cam.mode === 'follow' || plane) return waves || age > 30;         // with the waves off, 30 pictures a second do
  if (dot(cam.f, lastDraw.f) < 1 - 1e-11 || Math.abs(cam.fov / lastDraw.fov - 1) > 1e-5) return true;
  if (waves && (astro.starK > 0.01 || lakeInView())) return true;       // stars twinkle, waves move
  return age > 1000 || stillKey(now) !== lastDraw.key;
}
function frame(now) {
  requestAnimationFrame(frame);
  now = performance.now();
  const dt = clamp((now - lastFrame) / 1000, 0, 0.1); lastFrame = now;
  // Below about 30 frames a second for a while: draw at a lower resolution
  slow = dt > 0.034 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 45 && view.quality > 0.5) { view.quality = Math.max(0.5, view.quality * 0.75); slow = 0; }
  stepAircraft(dt, now);
  const tgt = stepCamera(dt, now);
  if (!gl.isContextLost() && needsDrawing(now)) { draw(now); lastDraw = { t: now, f: [...cam.f], fov: cam.fov, key: stillKey(now) }; if (snap) savePicture(); }
  stepSound();
  const idle = now > idleAt && $('menu').hidden && !document.querySelector('.chrome :focus-visible');
  document.body.classList.toggle('idle', idle);
  if (!idle) { drawLabels(tgt); drawStrip(tgt); }
  if (now - lastWords > 400) { lastWords = now; writeWords(tgt); }
}
if (gl) {
  initGL(); loadLand(); loadSettings(); endStartCredit();
  canvas.addEventListener('webglcontextlost', e => e.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { initGL(); loadLand(); });
  document.addEventListener('visibilitychange', () => { if (audio.on) document.hidden ? audio.ctx.suspend() : audio.ctx.resume(); if (!document.hidden) { lastFrame = performance.now(); } });
  requestAnimationFrame(frame);
}
