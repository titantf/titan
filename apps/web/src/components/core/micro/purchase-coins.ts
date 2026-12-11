/**
 * The coin throw of a purchase moment, worked out ahead of time so CSS can
 * fly it. Every coin rises to its peak and falls under the same gravity, and
 * every flight is timed so the peak lands at the same moment of its own
 * animation (`APEX_AT`). That lets one keyframe set (`buy-coin-y` in
 * purchase.css) draw a true parabola for all of them: an ease-out quadratic
 * up, an ease-in quadratic down, while the sideways drift runs linear.
 */

/** Where the peak sits in every coin's flight, as a fraction of its time. */
export const APEX_AT = 0.38;

/** Pixels per second squared: snappy, a coin is not a feather. */
const GRAVITY = 2600;

export const MIN_COINS = 10;
export const MAX_COINS = 16;

export interface CoinFlight {
	delayMs: number;
	durationMs: number;
	/** Sideways travel over the whole flight, px (negative = left). */
	dx: number;
	/** Where it ends below the start, px (positive = down). */
	land: number;
	/** Height of the peak above the start, px. */
	peak: number;
	/** Diameter, px. */
	size: number;
	/** Turns about its vertical axis, signed, in degrees. */
	spin: number;
	/** A slight lean of the coin's face, degrees. */
	tilt: number;
}

const clamp = (n: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, n));

/** How many coins a moment throws: a big buy throws the most. */
export function coinCount(big: boolean): number {
	return big ? MAX_COINS : 12;
}

/**
 * Seeds a fan of coins thrown up from one point. `random` is injectable so
 * tests are deterministic; it must return numbers in [0, 1).
 */
export function seedCoins(
	count: number,
	{
		big = false,
		random = Math.random,
	}: { big?: boolean; random?: () => number } = {}
): CoinFlight[] {
	const n = clamp(Math.round(count), MIN_COINS, MAX_COINS);
	const spread = big ? 190 : 150;
	const height = big ? 230 : 190;
	return Array.from({ length: n }, (_, i) => {
		// -1 (far left) .. 1 (far right), evenly fanned then jittered.
		const lane = clamp(
			(i / (n - 1)) * 2 - 1 + (random() * 2 - 1) * 0.12,
			-1,
			1
		);
		// The middle of the fan goes highest; the edges lob out lower.
		const peak =
			height * (0.55 + random() * 0.45) * (1 - 0.35 * Math.abs(lane));
		const rise = Math.sqrt((2 * peak) / GRAVITY);
		const total = rise / APEX_AT;
		const fall = total - rise;
		const drop = (GRAVITY * fall * fall) / 2;
		const turns = 1 + random() * 1.5;
		return {
			delayMs: Math.round(random() * 90),
			dx: Math.round(lane * spread * (0.7 + random() * 0.5)),
			durationMs: Math.round(total * 1000),
			land: Math.round(drop - peak),
			peak: Math.round(peak),
			size: Math.round((big ? 16 : 14) + random() * 6),
			spin: Math.round(turns * 360 * (random() < 0.5 ? -1 : 1)),
			tilt: Math.round((random() * 2 - 1) * 25),
		};
	});
}

/**
 * Keeps something centred on `x` but at most `half` px wide on each side
 * inside the viewport, `pad` px from its edges. A viewport too narrow for it
 * gets it centred.
 */
export function clampCenterX(
	x: number,
	viewport: number,
	half: number,
	pad = 12
): number {
	const lo = pad + half;
	const hi = viewport - pad - half;
	if (lo > hi) {
		return viewport / 2;
	}
	return clamp(x, lo, hi);
}

/** The chip's height plus how far it drifts up (purchase.css `buy-chip`). */
const CHIP_RISE = 30 + 30;

/**
 * Where the chip's bottom edge sits (it is drawn above that line and drifts
 * up). Just above the button when there is room for the whole rise; below
 * it when the button is near the top of the screen, so the chip is never
 * cut off by the viewport edge.
 */
export function placeChipY(
	y: number,
	/** Half the button's height, or the stamp's, whichever is taller. */
	reach: number,
	pad = 8
): number {
	const above = y - reach - pad;
	if (above - CHIP_RISE >= pad) {
		return above;
	}
	return y + reach + pad + CHIP_RISE;
}
