/*
 * fast.h - accelerated replacements for the three ITU routines that dominate
 *          the run time. The files in vendor/ are left untouched: build.sh
 *          links fast/X.c instead of vendor/X.c.
 *
 * Results are bit-identical to the reference code (tests/compare.mjs checks
 * it), with one deliberate exception, the interpolation fix documented in
 * CalculateCPParameters.c. -DOHP_REFERENCE_INTERP disables that fix.
 */
#ifndef OHP_FAST_H
#define OHP_FAST_H

#include <stdint.h>
#include <string.h>

/* Changes whenever the month's data or the SSN change: memos are keyed on it. */
extern unsigned ohp_generation;
/* Call after loading new ionospheric data. */
void ohp_fast_invalidate(void);
/* Call before reading ohp_generation: detects a new month index or SSN. */
void ohp_fast_sync(int month, int ssn);

/* Hash of a location (exact bits) and a small salt, for direct-mapped memos. */
static inline unsigned ohp_hash(double a, double b, unsigned salt) {
	uint64_t x, y;
	memcpy(&x, &a, sizeof x);
	memcpy(&y, &b, sizeof y);
	x ^= y * 0x9E3779B97F4A7C15ull;
	x ^= salt * 0xD6E8FEB86659FD93ull;
	x ^= x >> 32;
	x *= 0xD6E8FEB86659FD93ull;
	return (unsigned)(x >> 40);
}

#endif
