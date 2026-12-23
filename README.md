# HF Prop — ITU-R P.533 HF propagation, 100 % in the browser

A static web app (no server, no backend) that runs the official
**ITU-R P.533-14** HF propagation method (ITU-R Study Group 3 reference code,
ITURHFProp v14.3) compiled to WebAssembly.

- **Path** tab: set your station (TX) and a receiver (RX) on the map, by Maidenhead
  locator or by lat/lon. You get, per band (160 m → 10 m): reliability, SNR, margin
  over the mode's required SNR, a 24 h × band heatmap, and the MUF / FOT curve.
- **Coverage map** tab: world maps from your station of the **best frequency (FOT)**,
  the **MUF**, or the **reliability / SNR on one band**. Progressive rendering:
  a 12° grid appears almost instantly, then it is refined to 6°, 3° and 1.5° (the final resolution, from 12° to 0.75°, is selectable).
- Settings: month, UTC hour, sunspot number (automatic from NOAA SWPC, or manual),
  power (from 10 mW), mode (SSB, CW, FT8, FT4, WSPR, AM), TX/RX antenna (isotropic, ¼λ vertical,
  ½λ dipole, 3-element Yagi + height), receiver noise environment.
- The state is kept in the URL, so a prediction can be shared as a link.

## Deploy on GitHub Pages

1. Create a repository and push this folder to its `main` branch.
2. *Settings → Pages → Build and deployment → Source: **GitHub Actions***.
3. The `Deploy to GitHub Pages` workflow publishes the `web/` folder. That's all:
   the WebAssembly engine and the data are already in the repository.

Local test: `cd web && python3 -m http.server 8000`, then open http://localhost:8000
(a web server is needed: module workers and `fetch` don't work from `file://`).
Unit and engine tests: `node tests/unit.mjs && node tests/smoke.mjs`.

## Where the data lives

| What | Where | Size |
|---|---|---|
| Ionospheric maps foF2 / M(3000)F2 (1 file per month) | `web/data/ionMM.pk.gz`, in the repo | ≈3.5 MB/month, 42 MB total |
| Noise coefficients (1 per month), P.1239 decile table | `web/data/*.txt.gz`, in the repo | ≈70 kB each |
| Sunspot number | NOAA SWPC JSON API, fetched when the page opens (cached 12 h, or 15 min after a partial answer) | a few kB |

The ITU coefficients never change, so they are in the repository: no third-party
dependency, and a browser only downloads the month it needs, once (Cache Storage).
Only the solar index, which does change, comes from an API. If NOAA is unreachable,
you can enter the SSN by hand.

**Sunspot number scale.** NOAA and SILSO publish the smoothed SSN on the version 2
scale (since 2015), but the ITU maps are built on version 1. The app converts NOAA
values as prescribed by [Rec. ITU-R P.371-9](https://www.itu.int/rec/R-REC-P.371/en)
(`v1 = v2 × 0.6`). A manual SSN must be on the version 1
scale: the app shows a reminder next to the field. Values saved in the browser or in
links shared before this conversion existed are not converted.

The ionospheric files are re-packed by `scripts/pack_data.py` (uint16 quantisation
— 0.33 kHz on foF2 — delta coding + byte planes): 3.5 MB instead of 9.4 MB gzipped
per month, with no measurable effect on the results.

## Why it is fast

OpenHamClock's WASM port runs ITURHFProp's `main()`: every call re-reads 11 MB of
coefficients, parses a text config and writes a text report. Here:

- `engine/ohp.c` is a small driver that **loads the month once**, then calls `P533()`
  directly.
- `engine/fast/` replaces the three ITU routines that took most of the time: the
  magnetic field is computed once per point instead of once per hour, and hours and
  bands of the same path share their control points. A path takes ≈0.05 ms on
  average on a map (0.4 ms with the ITU code alone), with bit-identical results.
- A **pool of Web Workers** (one engine each, ≈45 MB) splits the map grid.
- **Coarse to fine progressive grid** with reuse of points already computed, and
  bilinear interpolation for display.
- MUF / FOT maps need only **one** run per point (the MUF doesn't depend on the frequency).
- "Follow" antennas (always pointed at the other station) are stored as a single
  elevation profile: no pattern recomputation per point.

## Model and limits

- Monthly median predictions (statistical): magnetic storms, sporadic-E, aurora
  and day-to-day variability are not modelled.
- P.533 is fairly **conservative**: in SSB (10 dB in 3 kHz) many paths come out
  "Poor"; in FT8 the same path will often be open.
- Antennas: analytic patterns over average ground (εr = 13, σ = 5 mS/m), not NEC
  models. Good enough for comparisons, not to dimension an antenna.
- MUF = median MUF (50 % of days); FOT = MUF exceeded on 90 % of days.

- One deviation from the ITU code: it interpolates the foF2 / M(3000)F2 maps the wrong
  way round inside each 1.5° cell in the southern and western hemispheres (up to
  0.5 MHz on foF2, with a jump at each cell border). This is fixed in
  `engine/fast/CalculateCPParameters.c`, which explains the details.

## Rebuild the engine (optional)

With [wasi-sdk](https://github.com/WebAssembly/wasi-sdk/releases) (same toolchain as CI, version pinned in
`.github/workflows/build-engine.yml`):

```bash
curl -fsSL https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-35/wasi-sdk-35.0-x86_64-linux.tar.gz | tar xz -C /opt
WASI_SDK=/opt/wasi-sdk-35.0-x86_64-linux engine/build.sh   # → web/engine/p533.wasm
node tests/smoke.mjs                                       # quick check
```

The build is reproducible, and CI checks that the committed file matches the sources.
To check `engine/fast/` against the unmodified ITU code:

```bash
VARIANT=reference OUT=/tmp/ref.wasm engine/build.sh
VARIANT=check OUT=/tmp/check.wasm engine/build.sh    # fast/ without the interpolation fix
node tests/compare.mjs /tmp/ref.wasm /tmp/check.wasm
```

Or with distro clang (older `wasm32-wasi` sysroot layout):
`sudo apt install clang lld wasi-libc libclang-rt-18-dev-wasm32 && TARGET=wasm32-wasi engine/build.sh`.

Data (if you want to regenerate it): clone
https://github.com/ITU-R-Study-Group-3/ITU-R-HF (tag v14.3) and run
`python3 scripts/pack_data.py ITU-R-HF/ITURHFProp/Data web/data` (this also
refreshes the versioned browser-cache name in `web/js/data-version.js`).

## Credits & licences

- **ITU-R P.533 / P.372 engine and data**: ITU-R Study Group 3 (Behm, Engelbrecht,
  Watson…). *"It may be used by implementers in their implementation of the
  Recommendation … free from any copyright assertions"*, provided AS IS. Sources in
  `engine/vendor/` (unmodified, apart from the static build via `engine/ohp_shim.h`);
  accelerated versions of three of them in `engine/fast/`.
- Idea of the WASM port: [OpenHamClock](https://github.com/accius/openhamclock) (MIT).
- [Leaflet](https://leafletjs.com) (BSD-2), [browser_wasi_shim](https://github.com/bjorn3/browser_wasi_shim) (MIT/Apache-2.0).
- Basemap © OpenStreetMap contributors. Solar data: NOAA SWPC.
