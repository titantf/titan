// Team limits of the hub map configs, replayed by map-cfg-loader.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
	CYCLE_RE,
	DODGEBALL,
	LINE_RE,
	MAP_CYCLE,
	play,
	type Server,
	X1000,
} from "./map-cfg-loader";

const LIST_RE = /^\s*"(?<list>[^"]+)"\s*$/u;

describe("hub map-cfg: no team limit where two teams do not fight (issue #1529)", () => {
	const LISTS = [
		"Adventure",
		"Adventure Classics",
		"Adventure Classics 2021",
		"Boss Fight",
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

	test("every Adventure, Sandbox and boss map lets players join any team size", () => {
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

	test("the next map has its own mode's limit again", () => {
		for (const next of [X1000, DODGEBALL, "dm_office", "sb_example"]) {
			expect(balance(play("trade_mega", next))).toEqual(balance(play(next)));
			expect(balance(play(next))).toEqual(["1", "1"]);
		}
	});
});
