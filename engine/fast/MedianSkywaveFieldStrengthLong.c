/*
 * Replaces MedianSkywaveFieldStrengthLong() of the vendor file of the same
 * name (P.533 section 5.3, paths longer than 7000 km); its helper routines
 * (FindMUFsandfM, FindfL, AntennaGain08, ...) are used as they are.
 *
 * The long model needs 24 hours of data at up to 28 points of the path. The
 * reference code computes every parameter of every point 24 times, for each
 * frequency and hour. Here:
 *  - what does not depend on the hour (position, magnetic field) is computed
 *    once per point;
 *  - only what the model reads is computed: the solar zenith angle at the 90 km
 *    penetration points, foF2 and M(3000)F2 at the two control points;
 *  - the 24 h table is kept, so other hours and bands of the same path reuse it.
 */
#define MedianSkywaveFieldStrengthLong vendor_MedianSkywaveFieldStrengthLong
#include "../vendor/MedianSkywaveFieldStrengthLong.c" /* also includes the headers */
#undef MedianSkywaveFieldStrengthLong

#include "fast.h"

/* Solar declination and equation of time for each hour: same for all places. */
static struct SolarParameters sun[24];
static int sun_month = -1;

static struct ControlPt CP[MAXCP][24];
/* The path CP[][] was computed for. */
static struct {
	struct Location tx, rx;
	double distance;
	unsigned generation;
} table;

/* Geometry of the path: hop lengths and number of extra hops. */
struct Geometry {
	int nL, nM;
	double dL, dM, dh90;
};

/* Zeroed control point at index i of CP[][], positioned on the great circle. */
static struct ControlPt point(const struct PathData *path, const struct Geometry *g, int i) {
	struct ControlPt p;
	double fracd;

	memset(&p, 0, sizeof p);
	if (i == TdM2) fracd = (1.0 / (2.0 * (g->nM + 1)));
	else if (i == RdM2) fracd = (1.0 - (1.0 / (2.0 * (g->nM + 1))));
	else if (i % 2 == 0) fracd = ((i / 2) * g->dL + g->dh90) / path->distance; /* tx end of the hop */
	else fracd = ((i / 2 + 1) * g->dL - g->dh90) / path->distance; /* rx end */
	GreatCirclePoint(path->L_tx, path->L_rx, &p, path->distance, fracd);
	p.hr = (i == TdM2 || i == RdM2) ? 300.0 : 90.0;
	return p;
}

/* Same formula as SolarParameters(), for the zenith angle alone. */
static double zenith(struct Location L, double sinlat, double coslat, int hour) {
	const double zones = L.lng / (15.0 * D2R);
	const int tzone = (int)zones;
	const double toffset = (zones - (double)tzone) * 60.0 + sun[hour].eot;
	const double tst = ((double)hour + tzone) * 60 + toffset;
	const double ha = ((tst / 4.0) - 180) * D2R;
	double cosphi = (sinlat * sin(sun[hour].decl)) + (coslat * cos(sun[hour].decl) * cos(ha));

	if (fabs(cosphi) > 1.0) cosphi = (cosphi >= 0.0) ? 1.0 : -1.0;
	return acos(cosphi);
}

static void fill_table(struct PathData *path, const struct Geometry *g) {
	int i, t;

	if (sun_month != path->month) {
		struct ControlPt any;
		memset(&any, 0, sizeof any);
		for (t = 0; t < 24; t++) {
			SolarParameters(&any, path->month, (double)t);
			sun[t] = any.Sun;
		}
		sun_month = path->month;
	}
	for (i = 0; i < 2 * (g->nL + 1); i++) {
		const struct ControlPt p = point(path, g, i);
		const double sinlat = sin(p.L.lat), coslat = cos(p.L.lat);
		for (t = 0; t < 24; t++) CP[i][t].Sun.sza = zenith(p.L, sinlat, coslat, t);
	}
	for (i = TdM2; i <= RdM2; i++) {
		struct ControlPt p = point(path, g, i);
		magfit(&p, 100.0);
		magfit(&p, 300.0);
		for (t = 0; t < 24; t++) {
			CP[i][t] = p;
			CP[i][t].ltime = t;
			IonosphericParameters(&CP[i][t], path->foF2, path->M3kF2, t, path->SSN);
		}
	}
	table.tx = path->L_tx;
	table.rx = path->L_rx;
	table.distance = path->distance;
	table.generation = ohp_generation;
}

/* All parameters of point i at the current hour, copied to the path structure. */
static void export_point(struct PathData *path, const struct Geometry *g, int i, int index) {
	struct ControlPt p = point(path, g, i);
	CalculateCPParameters(path, &p);
	if (i == TdM2 || i == RdM2) p.foE = 0.0; /* as in the reference code */
	CopyCP(p, &path->CP[index]);
}

void MedianSkywaveFieldStrengthLong(struct PathData *path) {
	const double hr = 300.0; /* mirror reflection height for fL and fM */
	struct Geometry g;
	double deltaL, deltaM, i90, psi, f, Etl, elevation = 360.0;
	int n;

	if (!(path->distance >= 7000.0)) return;

	/* fL: equal hops of 3000 km or less. */
	for (n = 0; path->distance / (n + 1.0) > 3000.0; n++);
	g.nL = n;
	g.dL = path->distance / (g.nL + 1.0);
	deltaL = ElevationAngle(g.dL, hr);

	/* fM: equal hops of 4000 km or less, above the minimum elevation angle. */
	for (n = 0; path->distance / (n + 1.0) > 4000.0; n++);
	g.nM = n;
	g.dM = path->distance / (g.nM + 1.0);
	deltaM = ElevationAngle(g.dM, hr);
	if (deltaM < MINELEANGLEL * D2R) {
		g.nM += 1;
		g.dM = path->distance / (g.nM + 1.0);
		deltaM = ElevationAngle(g.dM, hr);
	}

	/* Where the rays cross the 90 km height. */
	i90 = IncidenceAngle(deltaL, 90.0);
	g.dh90 = R0 * (PI / 2.0 - deltaL - i90);

	ohp_fast_sync(path->month, path->SSN);
	if (table.generation != ohp_generation || table.distance != path->distance
		|| table.tx.lat != path->L_tx.lat || table.tx.lng != path->L_tx.lng
		|| table.rx.lat != path->L_rx.lat || table.rx.lng != path->L_rx.lng)
		fill_table(path, &g);

	psi = g.dM / (2.0 * R0);
	path->ptick = fabs(2.0 * R0 * (sin(psi) / cos(deltaM + psi))) * (g.nM + 1.0);
	path->E0 = 139.6 - 20.0 * log10(path->ptick);
	path->Gtl = AntennaGain08(*path, path->A_tx, TXTORX, &elevation);
	path->Gap = min(10.0 * log10(path->distance / (R0 * fabs(sin(path->distance / R0)))), 15.0);
	path->Ly = NOIL;
	path->fH = (CP[TdM2][path->hour].fH[HR300km] + CP[RdM2][path->hour].fH[HR300km]) / 2.0;

	FindMUFsandfM(path, CP, g.nM, g.dM);
	FindfL(path, CP, g.nL, g.dL, path->ptick, path->fH, i90);

	f = path->frequency;
	Etl = (pow((path->fL + path->fH), 2) / pow((f + path->fH), 2)) + (pow((f + path->fH), 2) / pow((path->fM + path->fH), 2));
	Etl = Etl * (pow((path->fM + path->fH), 2) / ((pow((path->fM + path->fH), 2)) + pow((path->fL + path->fH), 2)));
	path->F = 1.0 - Etl;
	Etl = path->E0 * (1.0 - Etl);
	path->El = Etl - 30.0 + path->txpower + path->Gtl + path->Gap - path->Ly;

	/* Beyond 9000 km this is the only model: set the path parameters. */
	if (path->distance > 9000.0) {
		path->ele = deltaM;
		export_point(path, &g, RdM2, Rd02);
		export_point(path, &g, TdM2, Td02);
		export_point(path, &g, 0, T1k);
		export_point(path, &g, 2 * g.nL, R1k);
		path->dmax = 4000.0;
	}
}
