// Engine smoke test with a few golden values (ITURHFProp/P.533 reference
// implementation compiled to WASM). Run with: node tests/smoke.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { createEngine, ANT, NOISE } from '../web/js/engine.js';

const root = new URL('../web/', import.meta.url);
const bytes = async (p) => new Uint8Array(await readFile(new URL(p, root)));
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b} ±${eps}`);

const eng = await createEngine({ fetchBytes: bytes, log: console.log });
let t = performance.now();
await eng.loadMonth(1);
console.log('loadMonth ms', (performance.now() - t).toFixed(0));
await assert.rejects(eng.loadMonth(13), /bad month/, 'reject invalid month');
await assert.rejects(eng.loadMonth(0), /bad month/, 'reject month zero');

const bands = [1.85, 3.6, 5.36, 7.1, 10.12, 14.1, 18.1, 21.1, 24.93, 28.3];
eng.setAntennaFreqs(bands);
eng.setParams({ ssn: 120, powerW: 100, bw: 3000, snrReq: 10, noise: NOISE.residential, year: 2025 });
eng.setAntenna(0, { type: ANT.iso }, bands.length);
eng.setAntenna(1, { type: ANT.iso }, bands.length);

// Atlanta -> London, 17 UTC Jan (golden values from the native P.533 code).
const atl = {};
for (const f of bands) {
  const r = eng.run(33.749, -84.388, 51.5074, -0.1278, 17, f);
  assert.ok(r, `result for ${f} MHz`);
  atl[f] = r;
  console.log(f, [r.opmuf.toFixed(1), r.snr.toFixed(1), r.rel.toFixed(0), r.dist.toFixed(0), r.ele.toFixed(1)].join(' '));
}
for (const r of Object.values(atl)) {
  near(r.dist, 6770, 5, 'Atlanta–London distance');
  near(r.opmuf, 25.4, 0.5, 'Atlanta–London OPMUF');
  assert.ok(r.ele >= 0 && r.ele <= 90, 'best-mode elevation in range');
}
near(atl[14.1].snr, -20.5, 0.5, 'Atlanta–London 20m SNR');
assert.ok(atl[21.1].rel >= 1 && atl[21.1].rel <= 10, 'Atlanta–London 15m reliability');

// Every hour/frequency must return a result (no silent nulls).
t = performance.now(); let n = 0;
for (let h = 0; h < 24; h++) {
  for (const f of bands) {
    const r = eng.run(48.85, 2.35, 40.7, -74.0, h, f);
    assert.ok(r, `Paris–New York ${h} UTC ${f} MHz`);
    n++;
  }
}
console.log('per call ms', ((performance.now() - t) / n).toFixed(3));

t = performance.now(); n = 0;
for (let lat = -80; lat <= 80; lat += 10) {
  for (let lon = -180; lon < 180; lon += 10) {
    const r = eng.run(48.85, 2.35, lat, lon, 12, 14.1);
    assert.ok(r, `grid point ${lat},${lon}`);
    n++;
  }
}
console.log('grid per call ms', ((performance.now() - t) / n).toFixed(3), n);

// Dipole path, then reload month 2 and month 1: results must be identical.
eng.setAntenna(0, { type: ANT.dipole, height: 10 }, bands.length);
eng.setAntenna(1, { type: ANT.dipole, height: 10 }, bands.length);
const dip = {};
for (const f of bands) {
  const r = eng.run(48.85, 2.35, 40.7, -74.0, 15, f);
  assert.ok(r, `dipole result for ${f} MHz`);
  dip[f] = r;
  console.log('dipole', f, [r.opmuf.toFixed(1), r.snr.toFixed(1), r.rel.toFixed(0), r.ele.toFixed(1)].join(' '));
}
near(dip[21.1].rel, 30, 3, 'dipole 15m reliability');
near(dip[21.1].snr, 6.1, 0.5, 'dipole 15m SNR');
near(dip[14.1].opmuf, 34.8, 0.5, 'dipole OPMUF');

await eng.loadMonth(2);
await eng.loadMonth(1);
for (const f of [7.1, 14.1, 21.1]) {
  const r = eng.run(48.85, 2.35, 40.7, -74.0, 15, f);
  near(r.rel, dip[f].rel, 1e-6, `month reload ${f} MHz reliability`);
  near(r.snr, dip[f].snr, 1e-6, `month reload ${f} MHz SNR`);
}

// Below 1 W (rejected by P533 itself) the power must still scale: -10 dB per decade.
const params = { ssn: 120, bw: 3000, snrReq: 10, noise: NOISE.residential, year: 2025 };
for (const rx of [[40.7, -74.0], [-33.9, 151.2]]) { // short and long models
  const snr = [2, 0.2, 0.02].map((powerW) => {
    eng.setParams({ ...params, powerW });
    return eng.run(48.85, 2.35, ...rx, 15, 14.1).snr;
  });
  near(snr[1], snr[0] - 10, 1e-6, '0.2 W is 10 dB below 2 W');
  near(snr[2], snr[0] - 20, 1e-6, '0.02 W is 20 dB below 2 W');
}
eng.setParams({ ...params, powerW: 100 });

// The ionospheric maps are interpolated without jumps at the borders of their
// 1.5° cells, in all four quadrants (the ITU code mirrors the cells to the
// south and west, see engine/fast/CalculateCPParameters.c).
for (const [lat, lon] of [[13.5, 60], [13.5, -60], [-13.5, 60], [-13.5, -60], [-33, -70.5], [0, 0], [0, -180]]) {
  const muf = (dLat, dLon) => eng.run(lat + dLat, lon + dLon, lat + dLat, lon + dLon, 15, 7.1).muf50;
  const e = 1e-5;
  near(muf(-e, e), muf(e, e), 1e-3, `no jump in latitude at ${lat},${lon}`);
  if (lon > -180) near(muf(e, -e), muf(e, e), 1e-3, `no jump in longitude at ${lat},${lon}`);
}

// A truncated ionosphere file must be rejected before it reaches the heap.
const bad = await createEngine({
  fetchBytes: async (p) => (p.includes('/ion') ? gzipSync(new Uint8Array(16)) : bytes(p)),
});
await assert.rejects(bad.loadMonth(1), /bad ion file/, 'reject truncated ionosphere');

console.log('smoke tests ok');
