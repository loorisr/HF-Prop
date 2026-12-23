/*
 * Replaces vendor/Magfit.c (P.1239 magnetic dip and gyrofrequency).
 *
 * The field depends on the location only, not on the hour or the frequency,
 * but P533() asks for it again for each of the 24 hours of a long path. Here:
 *  - results are memoised by location;
 *  - the 100 km and 300 km heights, always requested together, share the
 *    Legendre recursion and the trigonometry.
 * The order of the floating-point operations is that of the reference code,
 * so the results are bit-identical.
 */
#include <stdio.h>
#include <stdlib.h>
#include <math.h>

#include "Common.h"
#include "P533.h"
#include "fast.h"

/* Same coefficients as vendor/Magfit.c. */
static const double G[7][7] = {
	{ 0.000000, 0.304112, 0.024035, -0.031518, -0.041794, 0.016256, -0.019523 },
	{ 0.000000, 0.021474, -0.051253, 0.062130, -0.045298, -0.034407, -0.004853 },
	{ 0.000000, 0.000000, -0.013381, -0.024898, -0.021795, -0.019447, 0.003212 },
	{ 0.000000, 0.000000, 0.000000, -.0064960, 0.007008, -0.000608, 0.021413 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, -0.002044, 0.002775, 0.001051 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.000697, 0.000227 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.001115 },
};
static const double H[7][7] = {
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.000000 },
	{ 0.000000, -0.057989, 0.033124, 0.014870, -0.011825, -0.000796, -0.005758 },
	{ 0.000000, 0.000000, -0.001579, -0.004075, 0.010006, -0.002000, -0.008735 },
	{ 0.000000, 0.000000, 0.000000, 0.000210, 0.000430, 0.004597, -0.003406 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.001385, 0.002421, -0.000118 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, -0.001218, -0.001116 },
	{ 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, 0.000000, -0.000325 },
};
static const double CT[7][7] = {
	{ 0.0000000, 0.0000000, 0.33333333, 0.266666666, 0.25714286, 0.25396825, 0.25252525 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.200000000, 0.22857142, 0.23809523, 0.24242424 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.000000000, 0.14285714, 0.19047619, 0.21212121 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.000000000, 0.00000000, 0.11111111, 0.16161616 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.000000000, 0.00000000, 0.00000000, 0.09090909 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.000000000, 0.00000000, 0.00000000, 0.00000000 },
	{ 0.0000000, 0.0000000, 0.00000000, 0.000000000, 0.00000000, 0.00000000, 0.00000000 },
};

#define MEMO 512
static struct {
	struct Location L;
	double dip[2], fH[2];
	int used;
} memo[MEMO];

static const double heights[2] = { 100.0, 300.0 }; /* HR100km, HR300km */
static double arpow[2][7]; /* (R0 / (R0 + height)) ^ (N + 2) */

static void compute(struct Location L, double dip[2], double fH[2]) {
	double P[7][7] = {{0}}, DP[7][7] = {{0}};
	double cm[7], sm[7]; /* cos / sin (M * longitude) */
	double Fx[2] = {0}, Fy[2] = {0}, Fz[2] = {0};
	const double c = cos(L.lat), s = sin(L.lat);
	int N, M, h;

	if (arpow[0][1] == 0.0) {
		for (h = 0; h < 2; h++)
			for (N = 1; N <= 6; N++) arpow[h][N] = pow(R0 / (R0 + heights[h]), N + 2);
	}
	for (M = 0; M <= 6; M++) {
		cm[M] = cos(M * L.lng);
		sm[M] = sin(M * L.lng);
	}

	P[0][0] = 1.0;
	for (N = 1; N <= 6; N++) {
		double SUMX = 0.0, SUMY = 0.0, SUMZ = 0.0;
		for (M = 0; M <= N; M++) {
			double gh;
			if (N == M) {
				P[M][N] = c * P[M-1][N-1];
				DP[M][N] = c * DP[M-1][N-1] + s * P[M-1][N-1];
			} else if (N != 1) {
				P[M][N] = s * P[M][N-1] - CT[M][N] * P[M][N-2];
				DP[M][N] = s * DP[M][N-1] - c * P[M][N-1] - CT[M][N] * DP[M][N-2];
			} else {
				P[M][N] = s * P[M][N-1];
				DP[M][N] = s * DP[M][N-1] - c * P[M][N-1];
			}
			gh = G[M][N] * cm[M] + H[M][N] * sm[M];
			SUMZ = SUMZ + P[M][N] * gh;
			SUMX = SUMX + DP[M][N] * gh;
			SUMY = SUMY + M * P[M][N] * (G[M][N] * sm[M] - H[M][N] * cm[M]);
		}
		for (h = 0; h < 2; h++) {
			Fz[h] = Fz[h] + arpow[h][N] * (N + 1) * SUMZ;
			Fx[h] = Fx[h] - arpow[h][N] * SUMX;
			Fy[h] = Fy[h] + arpow[h][N] * SUMY;
		}
	}
	for (h = 0; h < 2; h++) {
		const double y = Fy[h] / c;
		dip[h] = atan(Fz[h] / sqrt(Fx[h] * Fx[h] + y * y));
		fH[h] = 2.8 * sqrt(Fx[h] * Fx[h] + y * y + Fz[h] * Fz[h]);
	}
}

void magfit(struct ControlPt *here, double height) {
	const unsigned k = ohp_hash(here->L.lat, here->L.lng, 0) % MEMO;
	const int h = (height == 100) ? HR100km : HR300km;

	if (!memo[k].used || memo[k].L.lat != here->L.lat || memo[k].L.lng != here->L.lng) {
		compute(here->L, memo[k].dip, memo[k].fH);
		memo[k].L = here->L;
		memo[k].used = 1;
	}
	here->dip[h] = memo[k].dip[h];
	here->fH[h] = memo[k].fH[h];
}
