import { describe, expect, it } from "bun:test";

import {
	mvmMissionComplete,
	mvmWave,
	normalizeMvmMap,
	normalizePopfile,
} from "./domains/presentation-gamemodes/mvm";

const STEAM = "76561198000000001";

const wave = (over: Record<string, unknown> = {}, player = {}) => ({
	durationSec: 180,
	map: "mvm_bigrock",
	players: [{ damage: 1000, steamId: STEAM, ...player }],
	popfile: "mvm_bigrock_advanced1",
	sessionKey: "0f1e2d3c4b5a4987",
	success: true,
	wave: 1,
	...over,
});

// #812: a refused `mvm.wave` loses the wave for everyone, so measured numbers
// and names are clamped / normalised instead of rejected.
describe("mvm.wave payload", () => {
	it("keeps damage past the old 10M cap (boosted-damage servers)", () => {
		const p = mvmWave.payload.parse(
			wave(
				{},
				{
					damage: 25_000_000,
					giantDamage: 12_000_000,
					tankDamage: 2_147_483_647,
				}
			)
		);
		expect(p.players[0]).toMatchObject({
			damage: 25_000_000,
			giantDamage: 12_000_000,
			tankDamage: 2_147_483_647,
		});
	});

	it("clamps out-of-range stats and durations instead of refusing the wave", () => {
		const p = mvmWave.payload.parse(
			wave({ durationSec: 99_999 }, { canteens: 500, deaths: -3, kills: 7.6 })
		);
		expect(p.durationSec).toBe(10_800);
		expect(p.players[0]).toMatchObject({ canteens: 100, deaths: 0, kills: 7 });
		expect(p.players[0]?.assists).toBe(0);
	});

	it("normalises popfiles and maps instead of refusing them", () => {
		const p = mvmWave.payload.parse(
			wave({
				map: "workshop/mvm_custom.ugc123456",
				popfile: "scripts\\population\\Night of the Attack (v2).pop",
			})
		);
		expect(p.map).toBe("mvm_custom");
		expect(p.popfile).toBe("Night_of_the_Attack__v2_");
		expect(mvmWave.payload.parse(wave({ popfile: undefined })).popfile).toBe(
			""
		);
	});

	it("still refuses what is really broken", () => {
		expect(mvmWave.payload.safeParse(wave({ wave: 0 })).success).toBe(false);
		expect(mvmWave.payload.safeParse(wave({ map: "" })).success).toBe(false);
		expect(mvmWave.payload.safeParse(wave({ players: [] })).success).toBe(
			false
		);
	});

	it("takes more than 32 players (100-slot servers)", () => {
		const players = Array.from({ length: 40 }, (_, i) => ({
			steamId: String(76_561_198_000_000_100n + BigInt(i)),
		}));
		expect(mvmWave.payload.safeParse(wave({ players })).success).toBe(true);
	});
});

describe("mvm.mission.complete payload", () => {
	it("normalises the popfile and clamps the duration", () => {
		const p = mvmMissionComplete.payload.parse({
			durationSec: 0,
			map: "mvm_bigrock",
			players: [STEAM],
			popfile: "population/mvm_bigrock_advanced1.pop",
			sessionKey: "0f1e2d3c4b5a4987",
			waves: 7,
		});
		expect(p.durationSec).toBe(1);
		expect(p.popfile).toBe("mvm_bigrock_advanced1");
		// Plugins from before the ratings (#1483) send no credits.
		expect(p.creditsDropped).toBeUndefined();
	});

	it("clamps the credit totals instead of refusing the mission", () => {
		const p = mvmMissionComplete.payload.parse({
			creditsAcquired: -5,
			creditsDropped: 9_999_999_999,
			durationSec: 60,
			map: "mvm_bigrock",
			players: [STEAM],
			sessionKey: "0f1e2d3c4b5a4987",
			waves: 7,
		});
		expect(p.creditsAcquired).toBe(0);
		expect(p.creditsDropped).toBe(2_147_483_647);
	});
});

describe("normalizers", () => {
	it("keep plain names as they are", () => {
		expect(normalizePopfile("mvm_bigrock_advanced1")).toBe(
			"mvm_bigrock_advanced1"
		);
		expect(normalizeMvmMap("ctf_2fort")).toBe("ctf_2fort");
		expect(normalizePopfile("a".repeat(300))).toHaveLength(128);
	});
});
