// Fort Fortune request schemas (what a client may send) and the catalog the
// interface is built on.
import { describe, expect, test } from "bun:test";

import {
	fortuneLandmarkSchema,
	fortuneRaidPickSchema,
	fortuneSpinSchema,
	fortuneSteamIdParamSchema,
	fortuneTargetSchema,
} from "./fortune";
import {
	FORTUNE_BETS,
	FORTUNE_ID,
	FORTUNE_LANDMARKS_PER_MAP,
	FORTUNE_LAST_MAP,
	FORTUNE_MAPS,
	FORTUNE_NAME,
	FORTUNE_PLAYABLE_MAPS,
	FORTUNE_RULES,
	FORTUNE_SLOTS,
	FORTUNE_SPINS_PER_HOUR,
	FORTUNE_SYMBOLS,
	fortuneLandmarkIndex,
	fortuneMap,
	isFortuneBet,
	isFortuneSymbol,
} from "./fortune-catalog";

const ok = (
	schema: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown
) => schema.safeParse(v).success;

describe("requests", () => {
	test("a bet is one of the allowed whole numbers", () => {
		for (const bet of FORTUNE_BETS) {
			expect(ok(fortuneSpinSchema, { bet })).toBe(true);
		}
		for (const bet of [0, 4, 6, -1, 1.5, "1", null, 1e9, Number.NaN]) {
			expect(ok(fortuneSpinSchema, { bet })).toBe(false);
		}
		expect(ok(fortuneSpinSchema, {})).toBe(false);
	});

	test("a spin carries nothing but the bet", () => {
		const parsed = fortuneSpinSchema.parse({
			bet: 2,
			coins: 999_999,
			reels: ["rocket", "rocket", "rocket"],
		});
		expect(parsed).toEqual({ bet: 2 });
	});

	test("a landmark id is a short slug", () => {
		expect(ok(fortuneLandmarkSchema, { landmarkId: "red-fort" })).toBe(true);
		for (const landmarkId of [
			"",
			"Red Fort",
			"../etc",
			"a--b",
			"-a",
			"$where",
			"a".repeat(41),
			3,
			{ $ne: "" },
		]) {
			expect(ok(fortuneLandmarkSchema, { landmarkId })).toBe(false);
		}
	});

	test("a crate is spot 0 to 3", () => {
		for (const spot of [0, 1, 2, 3]) {
			expect(ok(fortuneRaidPickSchema, { spot })).toBe(true);
		}
		for (const spot of [-1, 4, 1.5, "0", null]) {
			expect(ok(fortuneRaidPickSchema, { spot })).toBe(false);
		}
	});

	test("a player is a SteamID64", () => {
		const steamId = "76561198000000001";
		expect(ok(fortuneTargetSchema, { steamId })).toBe(true);
		expect(ok(fortuneSteamIdParamSchema, { steamId })).toBe(true);
		for (const bad of ["", "me", "7656119800000000", "86561198000000001", 7]) {
			expect(ok(fortuneTargetSchema, { steamId: bad })).toBe(false);
			expect(ok(fortuneSteamIdParamSchema, { steamId: bad })).toBe(false);
		}
	});
});

describe("catalog", () => {
	test("the game has one id and one name", () => {
		expect(FORTUNE_ID).toBe("fortune");
		expect(FORTUNE_NAME).toBe("Fort Fortune");
	});

	test("ten maps of five landmarks, every id a unique slug on its map", () => {
		expect(FORTUNE_MAPS.map((m) => m.id)).toEqual([
			"2fort",
			"well",
			"granary",
			"badwater",
			"gravelpit",
			"dustbowl",
			"upward",
			"thundermountain",
			"harvest",
			"viaduct",
		]);
		expect(new Set(FORTUNE_MAPS.map((m) => m.bsp)).size).toBe(10);
		// Designer's five scene slots, filled in order on every map.
		for (const map of FORTUNE_MAPS) {
			expect(map.landmarks.map(({ x, y }) => ({ x, y }))).toEqual(
				FORTUNE_SLOTS.map(({ x, y }) => ({ x, y }))
			);
		}
		// Designer's final landmarks (DESIGN-ANSWERS, 9 Dec 2026), in slot order.
		const landmarkIds = FORTUNE_MAPS.map((m) =>
			m.landmarks.map((l) => l.id).join(" ")
		);
		expect(landmarkIds).toEqual([
			"red-fort bridge blu-fort sewers intel-room",
			"red-rocket-room railway blu-rocket-room red-yard blu-yard",
			"red-hq middle-point blu-hq red-house blu-house",
			"roof silos attic bunker pit",
			"radar laser-tower red-base radio-tower siding",
			"pillbox rocket factory balcony-house middle-building",
			"house spiral-bridge tiles-building b-hut pit",
			"log-house spiral sawmill barn binksi-logging",
			"red-farmhouse center-shed blu-farmhouse red-side-shed blu-side-shed",
			"red-scullery viaduct blu-scullery shack transition-building",
		]);
		expect(FORTUNE_SLOTS).toEqual([
			{ x: 18, y: 39 },
			{ x: 50, y: 35 },
			{ x: 82, y: 39 },
			{ x: 31, y: 74 },
			{ x: 70, y: 75 },
		]);
		for (const map of FORTUNE_MAPS) {
			expect(map.landmarks).toHaveLength(FORTUNE_LANDMARKS_PER_MAP);
			expect(new Set(map.landmarks.map((l) => l.id)).size).toBe(5);
			for (const landmark of map.landmarks) {
				expect(ok(fortuneLandmarkSchema, { landmarkId: landmark.id })).toBe(
					true
				);
				expect(landmark.name.length).toBeGreaterThan(2);
				for (const at of [landmark.x, landmark.y]) {
					expect(at).toBeGreaterThanOrEqual(0);
					expect(at).toBeLessThanOrEqual(100);
				}
			}
		}
	});

	test("only the maps with art are playable; the rest wait in the catalog", () => {
		expect(FORTUNE_PLAYABLE_MAPS).toBe(5);
		expect(FORTUNE_LAST_MAP).toBe(4);
		expect(FORTUNE_MAPS.length).toBeGreaterThan(FORTUNE_PLAYABLE_MAPS);
	});

	test("a map index is clamped into the playable maps, a landmark is found by id", () => {
		expect(fortuneMap(-4).id).toBe("2fort");
		expect(fortuneMap(3.9).id).toBe("badwater");
		expect(fortuneMap(99).id).toBe("gravelpit");
		expect(fortuneLandmarkIndex(fortuneMap(0), "intel-room")).toBe(4);
		expect(fortuneLandmarkIndex(fortuneMap(0), "rocket")).toBe(-1);
	});

	test("symbols and bets are closed lists", () => {
		expect([...FORTUNE_SYMBOLS].sort()).toEqual([
			"australium",
			"coin",
			"knife",
			"rocket",
			"sandvich",
			"uber",
		]);
		expect(isFortuneSymbol("rocket")).toBe(true);
		expect(isFortuneSymbol("crit")).toBe(false);
		expect(isFortuneBet(5)).toBe(true);
		expect(isFortuneBet(4)).toBe(false);
		expect(FORTUNE_SPINS_PER_HOUR).toBe(6);
	});

	test("the numbers the protections stand on keep their order", () => {
		const r = FORTUNE_RULES;
		expect(r.attackBlockedCoins).toBeLessThan(r.attackHitCoins);
		expect(r.regenCap).toBeLessThan(r.bonusCap);
		expect(r.raidPicks).toBeLessThan(r.raidCratePercent.length);
		expect(r.raidCratePercent.reduce<number>((a, b) => a + b, 0)).toBe(100);
		expect(r.raidSharePercentPerBet * Math.max(...FORTUNE_BETS)).toBeLessThan(
			100
		);
		expect(r.raidPotCapCoins).toBeLessThanOrEqual(r.raidPairDailyCoins);
		expect(r.newPlayerMs).toBeGreaterThan(0);
		expect(r.pairCooldownMs).toBeGreaterThan(r.pendingMs);
		expect(r.shieldCap).toBe(3);
	});
});
