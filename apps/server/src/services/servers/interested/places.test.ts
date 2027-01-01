// Where a contract is played, how many players it wants, and times as text
// (titantf/titan#2202). No database.
import { describe, expect, test } from "bun:test";
import type { LawFilter } from "@hype/game-contract";

import { type ChallengeServer, canRun } from "../challenge-now/rules";
import type { WantedContract } from "./contracts";
import {
	clockText,
	contractPlace,
	isPlaying,
	mapsOf,
	onMap as mapTarget,
	playableMaps,
	seatedOn,
} from "./places";

const server = (
	id: string,
	over: Partial<ChallengeServer> = {}
): ChallengeServer => ({
	busy: false,
	connectUrl: `steam://connect/${id}`,
	empty: true,
	free: 10,
	full: false,
	id,
	map: "cp_dustbowl",
	maps: ["cp_dustbowl", "pl_upward"],
	mission: "",
	missions: new Map(),
	modesOn: () => ["Normal"],
	name: id,
	playing: new Set(),
	...over,
});
const robots = server("robots", {
	map: "mvm_coaltown",
	maps: ["mvm_coaltown", "mvm_decoy"],
	missions: new Map([
		["mvm_coaltown", ["mvm_coaltown"]],
		["mvm_decoy", ["mvm_decoy"]],
	]),
	modesOn: () => ["MvM"],
});
const world = (...list: ChallengeServer[]) =>
	new Map(list.map((one) => [one.id, one]));
const onMap = (pattern: string) =>
	({ maps: { any: [{ match: "exact", pattern }] } }) as unknown as LawFilter;
const contract = (over: Partial<WantedContract>): WantedContract => ({
	filters: [],
	href: "/contracts/market",
	note: "Market contract",
	serverId: null,
	title: "Any",
	...over,
});

describe("the maps to pick from", () => {
	test("the ones a server can run, as when each map is asked for", () => {
		const all = world(
			server("payload", { map: "CP_Dustbowl", maps: ["pl_upward", "odd map"] }),
			server("robots", {
				map: "mvm_coaltown",
				maps: ["mvm_coaltown", "mvm_empty", "mvm_decoy"],
				missions: new Map([
					["mvm_coaltown", ["mvm_coaltown"]],
					["mvm_decoy", ["mvm_decoy_advanced"]],
					["mvm_empty", []],
				]),
				modesOn: () => ["MvM"],
			})
		);
		const one = [...mapsOf(all)].flatMap(([name, map]) =>
			canRun(all, mapTarget(map)) ? [name] : []
		);
		expect([...playableMaps(all)].sort()).toEqual(one.sort());
		expect(one.sort()).toEqual([
			"cp_dustbowl",
			"mvm_coaltown",
			"mvm_decoy",
			"pl_upward",
		]);
	});
});

describe("where a contract is played", () => {
	const all = world(server("payload"), robots);

	test("on its map, with who is there now", () => {
		const place = contractPlace(
			contract({ filters: [onMap("cp_dustbowl")] }),
			all
		);
		expect(place).toMatchObject({
			map: "cp_dustbowl",
			needed: 5,
			size: 12,
			wide: false,
		});
		expect(place?.servers.map(({ id }) => id)).toEqual(["payload"]);
	});

	test("one that only counts on robot maps wants a full team", () => {
		expect(
			contractPlace(contract({ filters: [onMap("mvm_decoy")] }), all)
		).toMatchObject({ map: "mvm_decoy", needed: 6, servers: [], size: 6 });
	});

	test("a map no server has cannot be played, a second task's map can", () => {
		const gone = onMap("koth_viaduct");
		expect(contractPlace(contract({ filters: [gone] }), all)).toBeNull();
		expect(
			contractPlace(contract({ filters: [gone, onMap("pl_upward")] }), all)?.map
		).toBe("pl_upward");
	});

	test("one that counts everywhere fits any server, and nobody has it on", () => {
		const busy = server("busy", { playing: new Set(["1", "2"]) });
		const place = contractPlace(
			contract({ filters: [{} as LawFilter] }),
			world(server("payload"), busy)
		);
		expect(place?.servers).toHaveLength(2);
		expect(place?.wide).toBe(true);
		expect(place && isPlaying(place, "1")).toBe(false);
	});

	test("one of a single server is only there", () => {
		const own = contract({ filters: [{} as LawFilter], serverId: "robots" });
		expect(contractPlace(own, all)).toMatchObject({
			map: "mvm_coaltown",
			play: null,
		});
		expect(contractPlace({ ...own, serverId: "gone" }, all)).toBeNull();
	});

	test("a party for one server fits on it", () => {
		const own = contract({ filters: [{} as LawFilter], serverId: "robots" });
		const place = contractPlace(own, all);
		expect(place?.size).toBe(12);
		expect(place && seatedOn(place, 9).size).toBe(9);
		expect(place && seatedOn(place, 24).size).toBe(12);
	});
});

describe("a time to beat", () => {
	test("reads as minutes, with hours when there are some", () => {
		expect(clockText(581.9)).toBe("9:41");
		expect(clockText(3729)).toBe("1:02:09");
		expect(clockText(7)).toBe("0:07");
	});
});
