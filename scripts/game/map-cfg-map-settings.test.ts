// Maps that need another mode than their name says, and settings a map asks for itself but may not
// set (maps may not run server commands: titan-lock), replayed by map-cfg-loader.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { groupMaps, play, X1000 } from "./map-cfg-loader";

/** What a map ends up with: its mode, its time limit and its plugins. */
const mode = (map: string) => {
	const { cvars, plugins } = play(X1000, map);
	return {
		minutes: cvars.get("mp_timelimit"),
		name: cvars.get("sm_servertype"),
		plugins: [...plugins].sort(),
	};
};

describe("hub map-cfg: maps with a dm_ name that are not Deathmatch", () => {
	test("every map of the Sandbox lists runs Sandbox (#4150)", () => {
		const maps = [...groupMaps("Sandbox"), ...groupMaps("Sandbox Classics")];
		expect(maps).toContain("dm_cloudcity");
		expect(maps).toContain("dm_island17");
		expect(maps.filter((map) => mode(map).name !== "Sandbox")).toEqual([]);
		for (const map of ["dm_cloudcity", "dm_island17"]) {
			expect(mode(map)).toEqual(mode("gm_example"));
		}
	});

	test("every map of the Adventure lists runs Hangout (#4151)", () => {
		const maps = [
			...groupMaps("Adventure"),
			...groupMaps("Adventure Classics"),
		];
		const dm = maps.filter((map) => map.startsWith("dm_"));
		expect(new Set(dm).size).toBe(5);
		expect(maps.filter((map) => mode(map).name !== "Hangout")).toEqual([]);
		for (const map of dm) {
			expect(mode(map)).toEqual(mode("trade_example"));
		}
	});

	test("the other dm_ maps still run Deathmatch", () => {
		expect(mode("dm_office").name).toBe("Deathmatch");
	});
});

describe("hub map-cfg: settings a map asks for itself", () => {
	const WANTED: [map: string, cvar: string, value: string, normal: string][] = [
		["achievement_engineer", "tf_flag_caps_per_round", "0", "3"],
		["achievement_engineer", "tf_ctf_bonus_time", "0", "10"],
		["trade_plaza_ox3_b4_fixed", "phys_pushscale", "25", "1"],
		["trade_plaza_2", "phys_pushscale", "25", "1"],
		["bhop_goldsrc_tf2", "sv_maxvelocity", "10000", "3500"],
		["bhop_kib", "sv_maxvelocity", "10000", "3500"],
		["surf_cyberwave", "sv_maxvelocity", "7500", "3500"],
		["surf_classics2_rc1", "sv_maxvelocity", "8000", "3500"],
	];

	for (const [map, cvar, value, normal] of WANTED) {
		test(`${map} runs with ${cvar} ${value}, the next map with ${normal}`, () => {
			expect(play(map).cvars.get(cvar)).toBe(value);
			expect(play(map, X1000).cvars.get(cvar)).toBe(normal);
		});
	}

	test("they keep the mode of their name", () => {
		expect(mode("achievement_engineer").name).toBe("Hangout");
		expect(mode("trade_plaza_ox3_b4_fixed").name).toBe("Hangout");
		expect(mode("bhop_kib").name).toBe("Bunny Hop");
		expect(mode("surf_cyberwave").name).toBe("Combat Surf");
	});
});
