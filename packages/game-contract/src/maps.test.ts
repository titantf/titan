// Domain maps: payload rules the plugin and the server rely on.
import { describe, expect, test } from "bun:test";

import {
	catalogue,
	LIMITS,
	MAP_KILLS_PER_EVENT,
	MAP_PLAYTIME_MAX_SECONDS,
	mapsKills,
	mapsObjective,
	mapsPlaytime,
	mapsRate,
	mapsRoundEnd,
	tfClassName,
} from ".";

const A = "76561198000000001";
const B = "76561198000000002";
const C = "76561198000000003";

const side = (steamId: string, team: 2 | 3) => ({
	class: 9,
	steamId,
	team,
	x: -12_345,
	y: 16_000,
});

describe("maps domain", () => {
	test("every type is declared under the maps domain", () => {
		const types = [...catalogue.events.values()]
			.filter((e) => e.domain === "maps")
			.map((e) => e.type)
			.sort();
		expect(types).toEqual([
			"maps.feedback",
			"maps.kills",
			"maps.loaded",
			"maps.objective",
			"maps.playtime",
			"maps.rate",
			"maps.rate.prompt",
			"maps.round.end",
		]);
		expect(mapsRate.immediate).toBe(true);
		expect(mapsKills.serverScoped).toBe(true);
		expect(mapsPlaytime.serverScoped).toBe(false);
	});

	test("class index names follow TFClassType", () => {
		expect(tfClassName(1)).toBe("scout");
		expect(tfClassName(4)).toBe("demoman");
		expect(tfClassName(9)).toBe("engineer");
		expect(tfClassName(0)).toBeNull();
		expect(tfClassName(10)).toBeNull();
	});

	test("playtime: at most one flush window, one slice per class and team", () => {
		const ok = mapsPlaytime.payload.safeParse({
			map: "cp_badlands",
			slices: [
				{ class: 1, seconds: 600, team: 2 },
				{ class: 1, seconds: 300, team: 3 },
			],
		});
		expect(ok.success).toBe(true);
		const tooLong = mapsPlaytime.payload.safeParse({
			map: "cp_badlands",
			slices: [
				{ class: 1, seconds: MAP_PLAYTIME_MAX_SECONDS, team: 2 },
				{ class: 2, seconds: 1, team: 2 },
			],
		});
		expect(tooLong.success).toBe(false);
		const twice = mapsPlaytime.payload.safeParse({
			map: "cp_badlands",
			slices: [
				{ class: 3, seconds: 10, team: 2 },
				{ class: 3, seconds: 10, team: 2 },
			],
		});
		expect(twice.success).toBe(false);
		const spectator = mapsPlaytime.payload.safeParse({
			map: "cp_badlands",
			slices: [{ class: 3, seconds: 10, team: 1 }],
		});
		expect(spectator.success).toBe(false);
	});

	test("kills: a full event stays under the payload limit", () => {
		const kills = Array.from({ length: MAP_KILLS_PER_EVENT }, () => ({
			assister: C,
			killer: side(A, 2),
			victim: side(B, 3),
		}));
		const parsed = mapsKills.payload.parse({
			kills,
			map: "pl_upward_with_a_long_workshop_name_final3",
		});
		expect(
			new TextEncoder().encode(JSON.stringify(parsed)).length
		).toBeLessThan(LIMITS.maxPayloadBytes);
		expect(
			mapsKills.payload.safeParse({ kills: [...kills, kills[0]], map: "a" })
				.success
		).toBe(false);
	});

	test("kills: world deaths have no killer; every human is referenced", () => {
		const p = mapsKills.payload.parse({
			kills: [
				{ killer: null, victim: side(A, 2) },
				{ assister: C, killer: side(B, 3), victim: side(A, 2) },
			],
			map: "koth_viaduct",
		});
		expect(p.kills[0]?.assister).toBeNull();
		expect(mapsKills.referencedPlayers?.(p).sort()).toEqual([A, A, B, C]);
	});

	test("coordinates and teams are bounded", () => {
		const far = { ...side(A, 2), x: 40_000 };
		expect(
			mapsKills.payload.safeParse({
				kills: [{ killer: null, victim: far }],
				map: "a",
			}).success
		).toBe(false);
		expect(
			mapsObjective.payload.safeParse({
				kind: "point",
				map: "cp_badlands",
				team: 0,
				x: 0,
				y: 0,
			}).success
		).toBe(false);
	});

	test("round end players are referenced; map names are BSP names", () => {
		const p = mapsRoundEnd.payload.parse({
			humans: 12,
			map: "cp_badlands",
			players: [{ bestLife: 7, steamId: A, team: 2 }],
			seconds: 420,
			winner: "red",
		});
		expect(mapsRoundEnd.referencedPlayers?.(p)).toEqual([A]);
		expect(
			mapsRoundEnd.payload.safeParse({ ...p, map: "workshop/cp_x.ugc1" })
				.success
		).toBe(false);
	});

	test("ratings are whole stars from 1 to 5", () => {
		for (const stars of [0, 6, 2.5]) {
			expect(
				mapsRate.payload.safeParse({ map: "cp_badlands", stars }).success
			).toBe(false);
		}
		expect(
			mapsRate.payload.safeParse({ map: "cp_badlands", stars: 5 }).success
		).toBe(true);
	});
});
