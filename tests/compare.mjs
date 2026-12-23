// Checks that engine/fast/ gives the same results as the ITU reference code,
// bit for bit. Build the two variants, then run:
//   VARIANT=reference OUT=/tmp/ref.wasm engine/build.sh
//   VARIANT=check OUT=/tmp/check.wasm engine/build.sh
//   node tests/compare.mjs /tmp/ref.wasm /tmp/check.wasm
// ("check" = fast/ without its deliberate interpolation fix.)
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createEngine } from '../web/js/engine.js';

const [refPath, newPath] = process.argv.slice(2);
if (!refPath || !newPath) { console.error('usage: node tests/compare.mjs reference.wasm check.wasm'); process.exit(2); }

const root = new URL('../web/', import.meta.url);
const load = (wasm) => createEngine({
  fetchBytes: async (p) => new Uint8Array(await readFile(p.endsWith('.wasm') ? wasm : new URL(p, root))),
});
const engines = [await load(refPath), await load(newPath)];
const bands = [1.85, 3.6, 5.36, 7.1, 10.12, 14.1, 18.1, 21.1, 24.93, 28.3];

// Deterministic pseudo-random numbers (mulberry32).
let seed = 12345;
const rnd = () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n) => Math.floor(rnd() * n);
const place = () => [rnd() * 178 - 89, rnd() * 360 - 180];

let cases = 0, long = 0;
function compare(...args) {
  const [a, b] = engines.map((e) => e.run(...args));
  assert.ok(a, `reference result for ${args}`);
  for (const k of Object.keys(a)) assert.ok(Object.is(a[k], b[k]), `${k} differs for ${args}: ${a[k]} != ${b[k]}`);
  cases++;
  if (a.dist >= 7000) long++;
}

for (const month of [1, 4, 7, 10]) {
  for (const e of engines) await e.loadMonth(month);
  // Two parameter sets per month: changing the SSN must invalidate the memos.
  for (let set = 0; set < 2; set++) {
    const params = { ssn: 1 + int(200), powerW: 100, bw: 3000, snrReq: 10, noise: int(4), year: 2026 };
    const ants = [0, 1].map(() => ({ type: int(4), height: 5 + int(20), heading: rnd() < 0.5 ? -1 : int(360) }));
    for (const e of engines) {
      e.setAntennaFreqs(bands);
      e.setParams(params);
      ants.forEach((a, i) => e.setAntenna(i, a, bands.length));
    }
    for (let i = 0; i < 1500; i++) compare(...place(), ...place(), int(24), bands[int(10)]);
    // Whole days on one path, as in the Path tab: exercises the 24 h table.
    for (let i = 0; i < 3; i++) {
      const p = [...place(), ...place()];
      for (let h = 0; h < 24; h++) for (const f of bands) compare(...p, h, f);
    }
    // Map nodes, poles side and antimeridian.
    for (let lat = -84; lat <= 84; lat += 12) for (let lon = -180; lon < 180; lon += 30) compare(48, 3, lat, lon, int(24), 14.1);
  }
}
assert.ok(long > 1000, 'enough long paths');
console.log(`compare ok: ${cases} cases bit-identical (${long} longer than 7000 km)`);
