import { describe, expect, test } from "bun:test";

import {
	APEX_AT,
	clampCenterX,
	coinCount,
	MAX_COINS,
	MIN_COINS,
	placeChipY,
	seedCoins,
} from "./purchase-coins";

/** A tiny seeded generator, so the throw is the same every run. */
function lcg(seed: number) {
	const mod = 2 ** 32;
	let s = ((seed % mod) + mod) % mod;
	return () => {
		s = (s * 1_664_525 + 1_013_904_223) % mod;
		return s / mod;
	};
}

describe("seedCoins", () => {
	test("throws between 10 and 16 coins", () => {
		expect(seedCoins(3, { random: lcg(1) })).toHaveLength(MIN_COINS);
		expect(seedCoins(40, { random: lcg(1) })).toHaveLength(MAX_COINS);
		expect(seedCoins(coinCount(false), { random: lcg(1) })).toHaveLength(12);
		expect(seedCoins(coinCount(true), { random: lcg(1) })).toHaveLength(16);
	});

	test("is deterministic for a given random source", () => {
		expect(seedCoins(12, { random: lcg(7) })).toEqual(
			seedCoins(12, { random: lcg(7) })
		);
	});

	test("every coin rises, then falls below where it started", () => {
		for (const coin of seedCoins(16, { big: true, random: lcg(3) })) {
			expect(coin.peak).toBeGreaterThan(0);
			expect(coin.land).toBeGreaterThan(0);
			// A real parabola timed to peak at APEX_AT drops (1-f)/f squared
			// times its rise height in total.
			const ratio = (coin.land + coin.peak) / coin.peak;
			expect(ratio).toBeCloseTo(((1 - APEX_AT) / APEX_AT) ** 2, 0);
			expect(coin.durationMs).toBeGreaterThan(500);
			expect(coin.durationMs).toBeLessThan(1400);
			expect(Math.abs(coin.spin)).toBeGreaterThanOrEqual(360);
			expect(Math.abs(coin.tilt)).toBeLessThanOrEqual(25);
		}
	});

	test("fans out to both sides and stays phone-sized", () => {
		const coins = seedCoins(12, { random: lcg(11) });
		expect(coins.some((c) => c.dx < 0)).toBe(true);
		expect(coins.some((c) => c.dx > 0)).toBe(true);
		for (const c of coins) {
			expect(Math.abs(c.dx)).toBeLessThanOrEqual(150 * 1.2 + 1);
		}
	});
});

describe("clampCenterX", () => {
	test("keeps a wide thing inside a 390 px phone", () => {
		expect(clampCenterX(20, 390, 100)).toBe(112);
		expect(clampCenterX(380, 390, 100)).toBe(278);
		expect(clampCenterX(200, 390, 100)).toBe(200);
	});

	test("centres when the viewport is too narrow", () => {
		expect(clampCenterX(10, 200, 160)).toBe(100);
	});
});

/** The chip is about this tall (purchase.css). */
const CHIP_HEIGHT = 30;

describe("placeChipY", () => {
	test("sits above a button with room for the chip to rise", () => {
		expect(placeChipY(400, 18)).toBe(374);
	});

	test("drops below a button near the top so nothing is cut off", () => {
		const y = placeChipY(59, 14);
		// Drawn above its bottom edge and drifting up 30 px, it still clears
		// the button.
		expect(y - CHIP_HEIGHT - 30).toBeGreaterThan(59 + 14);
	});
});
