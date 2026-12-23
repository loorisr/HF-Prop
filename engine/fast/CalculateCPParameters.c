/*
 * Wraps vendor/CalculateCPParameters.c.
 *
 * 1. Memoises CalculateCPParameters() by (location, hour): the ten bands of a
 *    path share the same control points, whatever the frequency.
 *
 * 2. Fixes the bilinear interpolation of the foF2 / M(3000)F2 maps. The ITU
 *    code measures the fractional row and column from the cell edge nearest to
 *    the equator / Greenwich meridian (it takes fabs() of the coordinate), but
 *    BilinearInterpolation() expects them from the southern and western edges.
 *    So in the southern and western hemispheres the cell was mirrored: at a map
 *    node the value came from the neighbouring node 1.5 deg away, with a jump
 *    at each cell border (up to 0.5 MHz on foF2). The north-east quadrant was
 *    right and is unchanged. Build with -DOHP_REFERENCE_INTERP to get the
 *    original behaviour back.
 */
#define CalculateCPParameters vendor_CalculateCPParameters
#define IonosphericParameters vendor_IonosphericParameters
#include "../vendor/CalculateCPParameters.c" /* also includes the headers */
#undef CalculateCPParameters
#undef IonosphericParameters

#include "fast.h"

unsigned ohp_generation = 1;
static int gen_month = -1, gen_ssn = -1;

void ohp_fast_invalidate(void) { ohp_generation++; }

void ohp_fast_sync(int month, int ssn) {
	if (month == gen_month && ssn == gen_ssn) return;
	gen_month = month;
	gen_ssn = ssn;
	ohp_generation++;
}

/*
 * Split a coordinate (in map steps from the equator / Greenwich) into the lower
 * neighbour index and the fraction above it.
 */
static int cell(double steps, int zero, double *frac) {
	const double f = fabs(steps) - (int)fabs(steps);
	*frac = (steps >= 0.0) ? f : 1.0 - f;
	return zero + (int)steps - (steps >= 0.0 ? 0 : 1);
}

void IonosphericParameters(struct ControlPt *here, float ****foF2, float ****M3kF2, int hour, int SSN) {
#ifdef OHP_REFERENCE_INTERP
	vendor_IonosphericParameters(here, foF2, M3kF2, hour, SSN);
#else
	const double inc = 1.5 * D2R;
	double r, c, f[2], M[2];
	int kL = cell(here->L.lat / inc, 60, &r), jL = cell(here->L.lng / inc, 120, &c);
	int kU = kL + 1, jR = jL + 1, m;

	/* No rollover at the poles; longitudes 0 and 240 are the same meridian. */
	if (kL < 0) kL = 0;
	if (kU > 120) kU = 120;
	if (jL < 0) jL = 240;
	if (jR > 240) jR = 0;

	for (m = 0; m < 2; m++) { /* SSN = 0 and SSN = 100 maps */
		f[m] = BilinearInterpolation(foF2[hour][jL][kL][m], foF2[hour][jR][kL][m],
			foF2[hour][jL][kU][m], foF2[hour][jR][kU][m], r, c);
		M[m] = BilinearInterpolation(M3kF2[hour][jL][kL][m], M3kF2[hour][jR][kL][m],
			M3kF2[hour][jL][kU][m], M3kF2[hour][jR][kU][m], r, c);
	}
	SSN = min(SSN, MAXSSN);
	here->foF2 = (f[1] * SSN + f[0] * (100.0 - SSN)) / 100.0;
	here->M3kF2 = (M[1] * SSN + M[0] * (100.0 - SSN)) / 100.0;
#endif
}

#define MEMO 1024
static struct {
	struct ControlPt cp;
	int hour;
	unsigned generation;
} memo[MEMO];

void CalculateCPParameters(struct PathData *path, struct ControlPt *here) {
	const unsigned k = ohp_hash(here->L.lat, here->L.lng, path->hour + 1) % MEMO;
	const struct ControlPt *c = &memo[k].cp;

	ohp_fast_sync(path->month, path->SSN);
	if (memo[k].generation != ohp_generation || memo[k].hour != path->hour
		|| c->L.lat != here->L.lat || c->L.lng != here->L.lng) {
		IonosphericParameters(here, path->foF2, path->M3kF2, path->hour, path->SSN);
		SolarParameters(here, path->month, (double)path->hour);
		FindfoE(here, path->month, path->hour, path->SSN);
		magfit(here, 100.0);
		magfit(here, 300.0);
		memo[k].cp = *here;
		memo[k].hour = path->hour;
		memo[k].generation = ohp_generation;
		return;
	}
	/* Copy only what this routine computes: the caller owns distance, hr and x. */
	here->foF2 = c->foF2;
	here->M3kF2 = c->M3kF2;
	here->foE = c->foE;
	here->ltime = c->ltime;
	here->Sun = c->Sun;
	memcpy(here->dip, c->dip, sizeof c->dip);
	memcpy(here->fH, c->fH, sizeof c->fH);
}
