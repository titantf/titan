// Team limits of the hub map configs, replayed by map-cfg-loader.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { GAME_MODES } from "../../packages/contracts/src/game-modes";
import {
	CYCLE_RE,
	cycleMaps,
	DODGEBALL,
	LINE_RE,
	lines,
	MAP_CYCLE,
	play,
	type Server,
	X1000,
} from "./map-cfg-loader";

const NO_ROUNDS_RE = /^(?:bowl|mge)_/u;
const LIST_RE = /^\s*"(?<list>[^"]+)"\s*$/u;

describe("hub map-cfg: no team limit where two teams do not fight (issue #1529)", () => {
	const LISTS = [
		"Adventure",
		"Adventure Classics",
		"Adventure Classics 2021",
		"Boss Fight",
		"Bunny Hop",
		"Jump",
		"Jump Classics",
		"Sandbox",
		"Sandbox Classics",
	];
	const listMaps = (wanted: string[]) => {
		let list = "";
		const maps: string[] = [];
		for (const line of readFileSync(MAP_CYCLE, "utf8").split(LINE_RE)) {
			list = LIST_RE.exec(line)?.groups?.list ?? list;
			const m = CYCLE_RE.exec(line);
			if (m?.groups?.map && wanted.includes(list)) {
				maps.push(m.groups.display ?? m.groups.map);
			}
		}
		return maps;
	};
	const balance = (s: Server) => [
		s.cvars.get("mp_autoteambalance"),
		s.cvars.get("mp_teams_unbalance_limit"),
	];

	test("every Adventure, Sandbox, Jump, Bunny Hop and boss map lets players join any team size", () => {
		const maps = listMaps(LISTS);
		expect(maps.length).toBeGreaterThan(100);
		const extra = [
			"raid_yetiboss",
			"rp_example",
			"scp_example",
			"tfkart_a",
			"quiz_millionaire_v3",
		];
		const limited = [...maps, ...extra].filter(
			(map) => balance(play(X1000, map)).join() !== "0,0"
		);
		expect(limited).toEqual([]);
	});

	test("boss maps with only a RED side put everyone on RED", () => {
		for (const map of [
			"boss_jevil_v5",
			"raid_yetiboss",
			"boss_roaring_knight",
			"boss_big_shot_v7",
		]) {
			expect(play(map).cvars.get("mp_humans_must_join_team")).toBe("red");
			expect(play(map, X1000).cvars.get("mp_humans_must_join_team")).toBe(
				"any"
			);
		}
	});

	test("TF2 and gScramble never scramble the boss maps and the quiz (#3517)", () => {
		for (const map of [...listMaps(["Boss Fight"]), "quiz_millionaire_v3"]) {
			// coming from a map that has gScramble
			const s = play("beerpong_b1", map);
			expect(s.cvars.get("mp_scrambleteams_auto")).toBe("0");
			expect(s.plugins.has("disabled/gscramble")).toBe(false);
			expect(play(map, X1000).cvars.get("mp_scrambleteams_auto")).toBe("1");
		}
	});

	test("TF2 never scrambles the teams of a Hangout map, the next map has it on again (#6247)", () => {
		const extra = [
			"crypto_forest_a2",
			"manor_of_mischief",
			"mre_highschool_a8d2",
		];
		const hangouts = [...cycleMaps(), ...extra].filter(
			(map) => play(map).cvars.get("sm_servertype") === "Hangout"
		);
		expect(hangouts).toEqual(expect.arrayContaining(["harbl_hotel", ...extra]));
		const scrambled = hangouts.filter(
			(map) => play(X1000, map).cvars.get("mp_scrambleteams_auto") !== "0"
		);
		expect(scrambled).toEqual([]);
		expect(play("harbl_hotel", X1000).cvars.get("mp_scrambleteams_auto")).toBe(
			"1"
		);
	});

	test("the next map has its own mode's limit again", () => {
		for (const next of [X1000, DODGEBALL, "dm_office", "sb_example"]) {
			for (const prev of ["trade_mega", "jump_beef", "bhop_kib"]) {
				expect(balance(play(prev, next))).toEqual(balance(play(next)));
			}
			expect(balance(play(next))).toEqual(["1", "1"]);
		}
	});

	test("Combat Surf is a team fight and keeps its limit", () => {
		expect(balance(play("bhop_kib", "surf_example"))).toEqual(["1", "1"]);
	});
});

describe("hub map-cfg: Jump maps", () => {
	test("jumpmode stays off: it ends the map after one finish and turns the resupply areas off", () => {
		const s = play("jump_beef");
		expect(s.plugins.has("disabled/jump/jse_core")).toBe(true);
		expect(s.plugins.has("disabled/jump/jumpmode")).toBe(false);
	});
});

describe("hub map-cfg: Bowling and MGE maps", () => {
	test("they end at the time limit, as they have no round that ends", () => {
		const maps = cycleMaps().filter((map) => NO_ROUNDS_RE.test(map));
		expect(maps.length).toBeGreaterThan(3);
		const endless = maps.filter(
			(map) => play(X1000, map).cvars.get("mp_match_end_at_timelimit") !== "1"
		);
		expect(endless).toEqual([]);
	});

	test("MGE allows every class from its first map on", () => {
		// mgemod makes the cvar when it loads and reads it only then
		const cfg = lines("mge/mge_.cfg").map((line) => line.trim());
		const load = cfg.indexOf("sm plugins load disabled/mge/mgemod");
		const set = cfg.findIndex((l) => l.startsWith("mgemod_allowed_classes"));
		const reload = cfg.indexOf("sm plugins reload disabled/mge/mgemod");
		expect(load).toBeGreaterThan(-1);
		expect(set).toBeGreaterThan(load);
		expect(reload).toBeGreaterThan(set);
	});
});

describe("hub map-cfg: racing maps", () => {
	test("the site knows the mode of each by its name, so its goals count there", () => {
		const modeOf = (map: string) => play(map).cvars.get("sm_servertype");
		const races = cycleMaps().filter((map) =>
			["Kart Racing", "Team Racing"].includes(modeOf(map) ?? "")
		);
		expect(races.length).toBeGreaterThan(3);
		const unknown = races.filter(
			(map) =>
				!GAME_MODES.some(
					({ maps, name }) =>
						name === modeOf(map) && maps.some((start) => map.startsWith(start))
				)
		);
		expect(unknown).toEqual([]);
	});
});
