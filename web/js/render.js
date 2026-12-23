// Coverage-map rendering: interpolates a lat/lon grid into a Web-Mercator
// image for L.imageOverlay, plus the color scales shared with the legend.

export const LAT_MAX = 84;

// Sequential single-hue blue ramp (light -> dark), from the design palette.
const BLUE = ['#cde2fb', '#b7d3f6', '#9ec5f4', '#86b6ef', '#6da7ec', '#5598e7', '#3987e5',
  '#2a78d6', '#256abf', '#1c5cab', '#184f95', '#104281', '#0d366b'];
const RED = '#e34948';
const BLUEPOLE = '#2a78d6';

function hex(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
const BLUE_RGB = BLUE.map(hex);

function rampAt(rgbList, t) {
  t = Math.max(0, Math.min(1, t)) * (rgbList.length - 1);
  const i = Math.min(rgbList.length - 2, Math.floor(t));
  const f = t - i;
  const a = rgbList[i], b = rgbList[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// One distinct, ordered hue per amateur band (low → high frequency).
const BAND_COLORS = ['#6a3d9a', '#2b4fb3', '#1f97d4', '#14a38b', '#43a843', '#a5c92a',
  '#f2c40f', '#f08c12', '#e2512b', '#c21a5c'];
const STATUS = { poor: '#ec835a', fair: '#fab219', good: '#0ca30c' };

/**
 * Discrete (classed) scale. Each class: { label, color: [r,g,b] }.
 * classOf(v) -> class index or -1 (transparent).
 */
function discrete({ classes, classOf, alpha, ...rest }) {
  return {
    ...rest, classes, classOf, alpha, discrete: true,
    color(v) {
      const k = classOf(v);
      if (k < 0) return null;
      const c = classes[k].color;
      return [c[0], c[1], c[2], alpha];
    },
  };
}

function discreteScaleFor(kind, { dark, snrReq, bands }) {
  if (kind === 'rel') {
    const cls = [
      { label: 'Poor (10–40 %)', color: hex(STATUS.poor) },
      { label: 'Fair (40–75 %)', color: hex(STATUS.fair) },
      { label: 'Open (≥ 75 %)', color: hex(STATUS.good) },
    ];
    return discrete({
      label: 'Reliability', unit: '%', classes: cls, alpha: 0.55,
      classOf: (v) => (!(v >= 10) ? -1 : v < 40 ? 0 : v < 75 ? 1 : 2),
    });
  }
  if (kind === 'snr') {
    // 5 dB steps of margin around the required SNR, diverging red → blue.
    const edges = [-15, -10, -5, 0, 5, 10, 15];
    const lo = hex(RED), hi = hex(BLUEPOLE);
    const neutral = dark ? hex('#383835') : hex('#f0efec');
    const mix = (m) => {
      const pole = m < 0 ? lo : hi, t = Math.min(1, Math.abs(m));
      return neutral.map((n, i) => Math.round(n + (pole[i] - n) * t));
    };
    const cls = [];
    for (let k = 0; k <= edges.length; k++) {
      const a = edges[k - 1], b = edges[k];
      const mid = a === undefined ? -17.5 : b === undefined ? 17.5 : (a + b) / 2;
      const label = a === undefined ? `< ${b} dB` : b === undefined ? `≥ +${a} dB`
        : `${a > 0 ? '+' : ''}${a} … ${b > 0 ? '+' : ''}${b} dB`;
      cls.push({ label, color: mix(mid / 17.5) });
    }
    return discrete({
      label: 'SNR margin vs. required', unit: 'dB', classes: cls, alpha: 0.62, edges,
      classOf(v) {
        if (!Number.isFinite(v)) return -1;
        const m = v - snrReq;
        let k = 0;
        while (k < edges.length && m >= edges[k]) k++;
        return k;
      },
    });
  }
  // 'muf' / 'fot': class = highest band at or below the frequency.
  const cls = bands.map((b, i) => ({ label: b.name, sub: `≥ ${b.f} MHz`, color: hex(BAND_COLORS[i % BAND_COLORS.length]) }));
  return discrete({
    label: kind === 'fot' ? 'Best band (from FOT)' : 'Highest band below MUF', unit: 'MHz', classes: cls, alpha: 0.55,
    bandsLegend: true,
    classOf(v) {
      if (!(v > 0)) return -1;
      let k = -1;
      for (let i = 0; i < bands.length; i++) if (bands[i].f <= v) k = i;
      return k;
    },
  });
}

/**
 * Color scale for a map kind. `dark` flips the sequential ramp so that
 * "more" is always the higher-contrast end against the basemap.
 * style: 'bands' (discrete classes) or 'gradient' (continuous).
 * Returns { color(v) -> [r,g,b,a] | null, unit, label, ... }. Continuous scales
 * are constant outside [lo, hi], in the unit of v (min / max are for the legend).
 */
export function scaleFor(kind, { dark, snrReq = 0, style = 'gradient', bands = [] }) {
  if (style === 'bands') return discreteScaleFor(kind, { dark, snrReq, bands });
  const seq = dark ? BLUE_RGB.slice().reverse() : BLUE_RGB;
  const neutral = dark ? hex('#383835') : hex('#f0efec');
  if (kind === 'rel') {
    return {
      label: 'Reliability', unit: '%', min: 0, max: 100, lo: 0, hi: 100, ticks: [0, 25, 50, 75, 100],
      color(v) {
        if (!(v >= 5)) return null;
        const c = rampAt(seq, v / 100);
        return [c[0], c[1], c[2], 0.2 + 0.6 * Math.min(1, v / 40)];
      },
      css: seq,
    };
  }
  if (kind === 'snr') {
    // Diverging around the mode's required SNR: red below, blue above.
    const lo = hex(RED), hi = hex(BLUEPOLE);
    return {
      label: 'SNR margin vs. required', unit: 'dB', min: -20, max: 20, ticks: [-20, -10, 0, 10, 20],
      lo: snrReq - 20, hi: snrReq + 20,
      color(v) {
        if (!Number.isFinite(v)) return null;
        const m = Math.max(-20, Math.min(20, v - snrReq)) / 20;
        const pole = m < 0 ? lo : hi;
        const t = Math.abs(m);
        return [neutral[0] + (pole[0] - neutral[0]) * t, neutral[1] + (pole[1] - neutral[1]) * t,
          neutral[2] + (pole[2] - neutral[2]) * t, 0.62];
      },
      diverging: [RED, dark ? '#383835' : '#f0efec', BLUEPOLE],
    };
  }
  // 'muf' and 'fot': MHz
  return {
    label: kind === 'fot' ? 'Best frequency (FOT)' : 'MUF (median)', unit: 'MHz', min: 0, max: 30, lo: 0, hi: 30,
    ticks: [0, 7, 14, 21, 28],
    color(v) {
      if (!(v > 0)) return null;
      const c = rampAt(seq, v / 30);
      return [c[0], c[1], c[2], 0.6];
    },
    css: seq,
  };
}

export function cssGradient(scale) {
  const stops = scale.diverging || scale.css.map((c) => `rgb(${c.join(',')})`);
  return `linear-gradient(to right, ${stops.join(',')})`;
}

/**
 * Regular grid helper. lats from -LAT_MAX..LAT_MAX, lons from -180..180-step.
 * get(i, j) returns the value at lat index i, lon index j (j wraps).
 */
export function makeGrid(step) {
  const nLat = Math.round((2 * LAT_MAX) / step) + 1;
  const nLon = Math.round(360 / step);
  return {
    step, nLat, nLon,
    lat: (i) => -LAT_MAX + i * step,
    lon: (j) => -180 + j * step,
  };
}

/** Finest map grid step (degrees): every selectable step is a multiple of it. */
export const FINEST_STEP = 0.75;

/**
 * Computed points of one configuration, for all grid steps at once: flat arrays
 * indexed on the finest grid, so a refined map reuses the coarser points.
 * Points are designated by their index ("cell") on that grid.
 */
export class GridStore {
  constructor() {
    this.fine = makeGrid(FINEST_STEP);
    const n = this.fine.nLat * this.fine.nLon;
    this.values = new Float32Array(n * 4); // muf50, muf90, snr, rel
    this.known = new Uint8Array(n);
  }

  /** Call fn(cell, position) for each point of the grid of this step. */
  _each(step, fn) {
    const grid = makeGrid(step), k = Math.round(step / FINEST_STEP);
    for (let i = 0, p = 0; i < grid.nLat; i++) {
      const row = i * k * this.fine.nLon;
      for (let j = 0; j < grid.nLon; j++, p++) fn(row + j * k, p);
    }
    return grid;
  }

  /** Cells of the grid of this step that are not computed yet. */
  missing(step) {
    const out = [];
    this._each(step, (cell) => { if (!this.known[cell]) out.push(cell); });
    return out;
  }

  /** [lat0, lon0, lat1, lon1, …] of the given cells. */
  positions(cells) {
    const out = new Float64Array(cells.length * 2);
    cells.forEach((cell, p) => {
      out[2 * p] = this.fine.lat(Math.floor(cell / this.fine.nLon));
      out[2 * p + 1] = this.fine.lon(cell % this.fine.nLon);
    });
    return out;
  }

  /** Store results (4 values per cell, in the order of `cells`). */
  put(cells, results) {
    cells.forEach((cell, p) => {
      for (let v = 0; v < 4; v++) this.values[cell * 4 + v] = results[p * 4 + v];
      this.known[cell] = 1;
    });
  }

  /** Extract a complete grid: { grid, raw } with 4 interleaved values per point. */
  extract(step) {
    const g = makeGrid(step);
    const raw = new Float32Array(g.nLat * g.nLon * 4);
    this._each(step, (cell, p) => {
      for (let v = 0; v < 4; v++) raw[p * 4 + v] = this.known[cell] ? this.values[cell * 4 + v] : NaN;
    });
    return { grid: g, raw };
  }
}

/**
 * Bilinear sample at lat/lon; NaN-aware. values[] is row-major nLat x nLon,
 * interleaved: the value of cell p is values[p * stride + off].
 */
export function sample(grid, values, lat, lon, stride = 1, off = 0) {
  const fi = (lat + LAT_MAX) / grid.step;
  let fj = (lon + 180) / grid.step;
  const i0 = Math.max(0, Math.min(grid.nLat - 2, Math.floor(fi)));
  const ti = Math.max(0, Math.min(1, fi - i0));
  const j0 = Math.floor(fj);
  const tj = fj - j0;
  const ja = ((j0 % grid.nLon) + grid.nLon) % grid.nLon;
  const jb = (ja + 1) % grid.nLon;
  const r0 = i0 * grid.nLon, r1 = r0 + grid.nLon;
  const v00 = values[(r0 + ja) * stride + off], v01 = values[(r0 + jb) * stride + off];
  const v10 = values[(r1 + ja) * stride + off], v11 = values[(r1 + jb) * stride + off];
  // Hot path (called per map pixel): no closures. v === v is false only for NaN.
  let s = 0, w = 0, ww;
  ww = (1 - ti) * (1 - tj); if (v00 === v00) { s += v00 * ww; w += ww; }
  ww = (1 - ti) * tj; if (v01 === v01) { s += v01 * ww; w += ww; }
  ww = ti * (1 - tj); if (v10 === v10) { s += v10 * ww; w += ww; }
  ww = ti * tj; if (v11 === v11) { s += v11 * ww; w += ww; }
  return w > 0.25 ? s / w : NaN;
}

const LUT_SIZE = 2048;
/** RGBA colors (0-255) of a continuous scale, sampled over [scale.lo, scale.hi]. */
function lutOf(scale) {
  if (!scale.lut) {
    scale.lut = new Uint8ClampedArray(LUT_SIZE * 4); // transparent where color() is null
    for (let i = 0; i < LUT_SIZE; i++) {
      const c = scale.color(scale.lo + ((scale.hi - scale.lo) * i) / (LUT_SIZE - 1));
      if (c) scale.lut.set([c[0], c[1], c[2], c[3] * 255], i * 4);
    }
  }
  return scale.lut;
}

/**
 * Draw one Web-Mercator map tile (Leaflet x/y/z) into `canvas`, which must
 * already be sized (canvas.width = tileSize * ratio). `field` = { grid,
 * values, stride, off }, sampled bilinearly. Discrete scales get a 1 px
 * darker outline on class boundaries; a 1 px margin around the tile keeps
 * the outline continuous across tile edges.
 */
export function drawTile(canvas, coords, tileSize, field, scale) {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!field) { ctx.clearRect(0, 0, W, H); return; }
  const img = ctx.createImageData(W, H);
  fillTile(img.data, W, H, coords, tileSize, field, scale);
  ctx.putImageData(img, 0, 0);
}

/** Pixels of drawTile(): fills the RGBA array `d`, initially transparent. */
export function fillTile(d, W, H, coords, tileSize, field, scale) {
  const world = tileSize * 2 ** coords.z * (W / tileSize); // world size in canvas pixels
  const gx0 = coords.x * W, gy0 = coords.y * H;
  const latAt = (gy) => (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * gy) / world)) * 180) / Math.PI;
  // gx / world in [0, 1) maps to -180..180; wrapped world copies fold back in.
  const lonAt = (gx) => { let l = ((gx / world) * 360) % 360; if (l < 0) l += 360; return l - 180; };
  const { grid, values, stride, off } = field;
  const M = W + 2; // rows are sampled with a 1 px margin on each side

  // The column neighbours and weights are the same for every row of the tile.
  const lons = new Float64Array(M), tx = new Float64Array(M);
  const ja = new Int32Array(M), jb = new Int32Array(M);
  for (let x = 0; x < M; x++) {
    lons[x] = lonAt(gx0 + x - 0.5);
    const fj = (lons[x] + 180) / grid.step, j = Math.floor(fj);
    tx[x] = fj - j;
    ja[x] = (j % grid.nLon) * stride + off;
    jb[x] = ((j + 1) % grid.nLon) * stride + off;
  }
  const line = new Float64Array(M);
  /** Sample canvas row y (margin included) into `line`. */
  const sampleRow = (y) => {
    const lat = latAt(gy0 + y + 0.5);
    if (!(Math.abs(lat) <= LAT_MAX)) { line.fill(NaN); return; }
    const fi = (lat + LAT_MAX) / grid.step;
    const i0 = Math.max(0, Math.min(grid.nLat - 2, Math.floor(fi)));
    const ty = Math.max(0, Math.min(1, fi - i0));
    const r0 = i0 * grid.nLon * stride, r1 = r0 + grid.nLon * stride;
    for (let x = 0; x < M; x++) {
      const a = ja[x], b = jb[x], t = tx[x];
      const lo = values[r0 + a] + (values[r0 + b] - values[r0 + a]) * t;
      const hi = values[r1 + a] + (values[r1 + b] - values[r1 + a]) * t;
      const v = lo + (hi - lo) * ty;
      // NaN: a corner has no data, let sample() weigh the others.
      line[x] = v === v ? v : sample(grid, values, lat, lons[x], stride, off);
    }
  };

  if (!scale.discrete) {
    const lut = lutOf(scale), k = (LUT_SIZE - 1) / (scale.hi - scale.lo);
    for (let y = 0, o = 0; y < H; y++) {
      sampleRow(y);
      for (let x = 1; x <= W; x++, o += 4) {
        const v = line[x];
        if (v !== v) continue;
        const c = Math.round(Math.max(0, Math.min(LUT_SIZE - 1, (v - scale.lo) * k))) * 4;
        d[o] = lut[c]; d[o + 1] = lut[c + 1]; d[o + 2] = lut[c + 2]; d[o + 3] = lut[c + 3];
      }
    }
    return;
  }

  const cls = new Int16Array(M * (H + 2));
  for (let y = -1, p = 0; y <= H; y++) {
    sampleRow(y);
    for (let x = 0; x < M; x++, p++) cls[p] = scale.classOf(line[x]);
  }
  const alpha = Math.round(scale.alpha * 255);
  for (let y = 0, o = 0; y < H; y++) {
    for (let x = 0; x < W; x++, o += 4) {
      const p = (y + 1) * M + x + 1, k = cls[p];
      if (k < 0) continue;
      const c = scale.classes[k].color;
      // Draw the line on the higher class only, so it stays 1 px wide.
      const edge = cls[p - 1] < k || cls[p + 1] < k || cls[p - M] < k || cls[p + M] < k;
      const f = edge ? 0.55 : 1;
      d[o] = c[0] * f; d[o + 1] = c[1] * f; d[o + 2] = c[2] * f; d[o + 3] = edge ? 235 : alpha;
    }
  }
}
