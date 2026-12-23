// Dependency-free unit tests for the geography and grid helpers.
// Run with: node tests/unit.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import {
  toLocator, parsePosition, distanceKm, bearingDeg,
  greatCircle, subsolar, nightPolygon,
} from '../web/js/geo.js';
import { LAT_MAX, FINEST_STEP, GridStore, makeGrid, sample, scaleFor, fillTile } from '../web/js/render.js';
import { parseMonth, ssnFor } from '../web/js/solar.js';
import { DATA_VERSION } from '../web/js/data-version.js';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b} ±${eps}`);

// ---- Maidenhead locators ----
assert.equal(toLocator(48.85, 2.35, 4), 'JN18', 'Paris locator');
for (const [lat, lon] of [[0, -180], [0, 180], [90, 0], [-90, 0], [89.999, 179.999], [-89.999, -179.999], [12.34, -56.78]]) {
  const loc = toLocator(lat, lon);
  assert.match(loc, /^[A-R]{2}\d\d[A-Xa-x]{2}$/, `valid locator for ${lat},${lon}: ${loc}`);
  const p = parsePosition(loc);
  assert.ok(p, `parse ${loc}`);
  // The centre of the subsquare is within half a subsquare of the input.
  near(p[0], lat, 1 / 48 + 1e-9, `lat round-trip ${loc}`);
  near(p[1], lon, 2 / 48 + 1e-9, `lon round-trip ${loc}`);
}

assert.deepEqual(parsePosition('JN18'), [48.5, 3]);
assert.deepEqual(parsePosition('JN18du'), [48.85416666666667, 2.2916666666666665]);
assert.equal(parsePosition('JN1812'), null, 'numeric subsquare requires letters');
assert.ok(parsePosition('JN18du12'), 'letter + numeric subsquare is valid');
assert.equal(parsePosition('JN18du123'), null, 'too many digits');
assert.equal(parsePosition('91, 0'), null, 'latitude out of range');
assert.equal(parsePosition('0, 181'), null, 'longitude out of range');
assert.deepEqual(parsePosition('0, 180'), [0, 180], '180° accepted, normalized later by setPos');
assert.equal(parsePosition('hello'), null);

// ---- Distances, bearings, great circles ----
near(distanceKm([48.85, 2.35], [40.71, -74.0]), 5837.1, 1, 'Paris–New York');
near(distanceKm([0, 0], [0, 90]), 10007.5, 1, 'quarter of the equator');
const brg = bearingDeg([48.85, 2.35], [40.71, -74.0]);
assert.ok(brg >= 0 && brg < 360, 'bearing in [0, 360)');
const gc = greatCircle([0, 170], [0, -170]);
assert.equal(gc.length, 2, 'antimeridian path is split');
for (const seg of gc) for (const [lat, lon] of seg) {
  assert.ok(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180, 'great-circle point in range');
}

// ---- Sun and terminator ----
const jun = subsolar(6, 12.5, 2026);
assert.ok(jun[0] > 23 && jun[0] < 23.5, 'June declination');
near(jun[1], -7.5, 1.0, 'subsolar longitude at 12:30 UTC');
const dec = subsolar(12, 12.5, 2026);
assert.ok(dec[0] < -23 && dec[0] > -23.5, 'December declination');
assert.equal(nightPolygon(6, 12.5, 2026).length, 183);
const night = nightPolygon(12, 0, 2026);
assert.ok(night.every(([lat, lon]) => lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180));

// ---- Grids and sampling ----
for (const step of [12, 6, 3, 1.5, 0.75]) {
  assert.equal((2 * LAT_MAX) % step, 0, `lat span divisible by ${step}`);
  assert.equal(360 % step, 0, `lon span divisible by ${step}`);
  assert.equal(step % FINEST_STEP, 0, `${step} is a multiple of the finest step`);
}
const g = makeGrid(1);
assert.equal(g.nLat, 2 * LAT_MAX + 1);
assert.equal(g.nLon, 360);
const vals = new Float32Array(g.nLat * g.nLon);
for (let i = 0; i < g.nLat; i++) for (let j = 0; j < g.nLon; j++) {
  vals[i * g.nLon + j] = g.lat(i) + Math.cos((g.lon(j) * Math.PI) / 180);
}
near(sample(g, vals, 10, 20), 10 + Math.cos((20 * Math.PI) / 180), 1e-4, 'bilinear sample at a grid point');
near(sample(g, vals, 10.5, 20.5), 10.5 + Math.cos((20.5 * Math.PI) / 180), 1e-4, 'bilinear sample at a cell centre');
near(sample(g, vals, 0, 179.5), Math.cos((179.5 * Math.PI) / 180), 1e-4, 'sample wraps across the antimeridian');
vals.fill(NaN);
assert.ok(Number.isNaN(sample(g, vals, 10, 20)), 'all-NaN neighbourhood gives NaN');
// A NaN corner still yields a finite value when other neighbours exist.
vals[0] = 1;
assert.ok(Number.isFinite(sample(g, vals, -LAT_MAX, -180)), 'NaN-aware bilinear');

// ---- Color scales ----
for (const kind of ['muf', 'fot', 'rel', 'snr']) {
  for (const style of ['bands', 'gradient']) {
    const s = scaleFor(kind, { dark: false, snrReq: 10, style, bands: [{ name: '20m', f: 14.1 }] });
    assert.equal(typeof s.color, 'function', `${kind}/${style} scale`);
  }
}

// ---- Computed-point store ----
{
  const store = new GridStore();
  const f = (lat, lon) => [lat, lon, lat + lon, lat - lon];
  const fill = (step) => {
    const cells = store.missing(step), pos = store.positions(cells);
    store.put(cells, Float32Array.from(cells.flatMap((_, p) => f(pos[2 * p], pos[2 * p + 1]))));
    return cells.length;
  };
  assert.equal(fill(12), 15 * 30, 'all points of the 12° grid');
  assert.equal(fill(6), 29 * 60 - 15 * 30, 'the 6° grid reuses the 12° points');
  assert.equal(store.missing(6).length, 0);
  const { grid, raw } = store.extract(6);
  for (const [i, j] of [[0, 0], [7, 13], [28, 59]]) {
    const p = (i * grid.nLon + j) * 4;
    assert.deepEqual([...raw.subarray(p, p + 4)], f(grid.lat(i), grid.lon(j)), `point ${i},${j}`);
  }
  assert.ok(Number.isNaN(store.extract(3).raw[4]), 'points not computed yet are NaN');
}

// ---- Tile drawing: same pixels as a direct sample of each one ----
{
  const grid = makeGrid(6), values = new Float32Array(grid.nLat * grid.nLon * 4);
  for (let i = 0; i < grid.nLat; i++) for (let j = 0; j < grid.nLon; j++) {
    values[(i * grid.nLon + j) * 4 + 1] = 15 + 14 * Math.sin(i / 3) * Math.cos((j * Math.PI) / 15);
  }
  values[(14 * grid.nLon + 30) * 4 + 1] = NaN; // a hole near 0°, 0°
  const field = { grid, values, stride: 4, off: 1 }, N = 64;
  const bands = [1.85, 3.6, 7.1, 14.1, 21.1, 28.3].map((f) => ({ name: `${f}`, f }));
  for (const style of ['bands', 'gradient']) for (const kind of ['fot', 'rel', 'snr']) {
    const scale = scaleFor(kind, { dark: false, snrReq: 10, style, bands });
    for (const c of [{ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 }, { x: 3, y: 1, z: 2 }, { x: 4, y: 3, z: 3 }]) {
      const d = new Uint8ClampedArray(N * N * 4);
      fillTile(d, N, N, c, 256, field, scale);
      const world = N * 2 ** c.z;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (c.y * N + y + 0.5)) / world))) * 180) / Math.PI;
        const lon = ((c.x * N + x + 0.5) / world) * 360 - 180;
        const v = Math.abs(lat) <= LAT_MAX ? sample(grid, values, lat, lon, 4, 1) : NaN;
        const want = scale.color(v), o = (y * N + x) * 4;
        const where = `${style}/${kind} tile ${c.z}/${c.x}/${c.y} pixel ${x},${y}`;
        if (style === 'bands' && want) {
          const f = d[o + 3] === 235 ? 0.55 : 1; // class outline
          for (let k = 0; k < 3; k++) near(d[o + k], want[k] * f, 0.51, where);
        } else if (!want) {
          assert.ok(d[o + 3] === 0 || kind === 'rel' && Math.abs(v - 5) < 0.05, `transparent ${where}`);
        } else if (!(kind === 'rel' && Math.abs(v - 5) < 0.05)) {
          for (let k = 0; k < 4; k++) near(d[o + k], want[k] * (k === 3 ? 255 : 1), 1.5, where);
        }
      }
    }
  }
}

// ---- Month typed by hand ----
for (const [text, want] of [['2026-12', '2026-12'], ['2026-3', '2026-03'], ['12/2026', '2026-12'], [' 3.2026 ', '2026-03'],
  ['2026/07', '2026-07'], ['13/2026', null], ['2026-00', null], ['1899-01', null], ['2101-01', null], ['December', null], ['', null], [undefined, null]]) {
  assert.equal(parseMonth(text), want, `month "${text}"`);
}

// ---- Sunspot number: NOAA version 2 -> ITU version 1 ----
{
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const realFetch = globalThis.fetch;
  const tables = {
    observed: [{ 'time-tag': '2026-05', smoothed_ssn: 84.7 }, { 'time-tag': '2026-06', smoothed_ssn: -1 }],
    predicted: [{ 'time-tag': '2026-12', predicted_ssn: 80.9 }],
  };
  globalThis.fetch = async (url) => ({ ok: true, json: async () => (url.includes('predicted') ? tables.predicted : tables.observed) });
  const may = await ssnFor(2026, 5), dec = await ssnFor(2026, 12), jun = await ssnFor(2026, 6);
  globalThis.fetch = realFetch;
  near(may.ssn, 50.82, 1e-9, 'observed SSN × 0.6');
  assert.equal(may.v2, 84.7);
  near(dec.ssn, 48.54, 1e-9, 'predicted SSN × 0.6');
  assert.deepEqual([dec.src, dec.tag, jun.tag], ['predicted', '2026-12', '2026-05']);
}

// ---- Data cache version (generated by scripts/pack_data.py) ----
const dataDir = new URL('../web/data/', import.meta.url);
const gz = (await readdir(dataDir)).filter((f) => f.endsWith('.gz')).sort();
const hash = createHash('sha256');
for (const f of gz) {
  hash.update(f);
  hash.update(await readFile(new URL(f, dataDir)));
}
assert.equal(DATA_VERSION, hash.digest('hex').slice(0, 12), 'data-version.js is up to date');

console.log('unit tests ok');
