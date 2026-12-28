// "Challenge now" (#1894): which server a player gets, and how a request goes
// on. No database.
import { describe, expect, test } from "bun:test";
import type { PlaceTarget } from "@hype/contracts/law-fit";

import {
	type Ask,
	type ChallengeServer,
	type Change,
	COMMAND_MS,
	canRun,
	changeStep,
	chooseInLine,
	chooseServer,
	FETCH_AGAIN_MS,
	FETCH_MS,
	isOn,
	LOAD_MS,
	placeInLine,
	readyStep,
	shownMission,
} from "./rules";

const DECOY = [
	"mvm_decoy",
	"mvm_decoy_intermediate",
	"mvm_decoy_advanced",
] as const;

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
	map: "mvm_coaltown",
	maps: ["mvm_coaltown", "mvm_decoy"],
	mission: "",
	missions: new Map([
		["mvm_coaltown", ["mvm_coaltown"]],
		["mvm_decoy", [...DECOY]],
	]),
	modesOn: () => ["MvM"],
	name: id,
	playing: new Set(),
	...over,
});
const world = (...list: ChallengeServer[]) =>
	new Map(list.map((one) => [one.id, one]));

const mission = (name: string, map = "mvm_decoy"): PlaceTarget => ({
	kind: "mission",
	map,
	mission: name,
});
const ADVANCED = mission("mvm_decoy_advanced");
const mapRule = (pattern: string, not: string[] = []): PlaceTarget => ({
	gamemodes: { any: [], none: [] },
	kind: "rule",
	maps: {
		any: [{ match: "exact", pattern }],
		none: not.map((one) => ({ match: "exact", pattern: one })),
	},
});
const ask = (over: Partial<Ask> = {}): Ask => ({
	party: 1,
	partyId: null,
	pings: {},
	target: ADVANCED,
	tried: new Set(),
	...over,
});
const first = () => 0;

/** The mission is on there, with somebody playing. */
const PLAYED = {
	empty: false,
	free: 5,
	map: "mvm_decoy",
	mission: "advanced",
} as const;

describe("the mission a server reports", () => {
	test("comes without the map's name", () => {
		expect(shownMission("mvm_decoy", "mvm_decoy_advanced")).toBe("advanced");
		expect(shownMission("mvm_decoy", "mvm_decoy")).toBe("");
	});

	test("a map's own mission is not on while another one is", () => {
		const own = server("a", { map: "mvm_decoy" });
		expect(isOn(own, "mvm_decoy", "mvm_decoy")).toBe(true);
		expect(isOn(own, "mvm_decoy", "mvm_decoy_advanced")).toBe(false);
		const advanced = server("a", { map: "mvm_decoy", mission: "advanced" });
		expect(isOn(advanced, "mvm_decoy", "mvm_decoy")).toBe(false);
		expect(isOn(advanced, "mvm_decoy", null)).toBe(true);
	});
});

describe("chooseServer", () => {
	test("where it is on with room comes first, and nothing is kept there", () => {
		const servers = world(server("empty"), server("on", PLAYED));
		const pings = { empty: 10, on: 200 };
		expect(chooseServer(servers, ask({ pings }), [], first)).toMatchObject({
			change: false,
			hold: false,
			serverId: "on",
		});
	});

	test("a party that does not fit there gets an empty server", () => {
		const servers = world(server("empty"), server("on", PLAYED));
		expect(chooseServer(servers, ask({ party: 6 }), [], first)).toEqual({
			change: true,
			hold: true,
			map: "mvm_decoy",
			mission: "mvm_decoy_advanced",
			serverId: "empty",
		});
	});

	test("of the empty ones the best ping wins", () => {
		const servers = world(server("a"), server("b"), server("c"));
		const pings = { a: 180, b: 35, c: 90 };
		const got = chooseServer(servers, ask({ pings }), [], first);
		expect(got?.serverId).toBe("b");
	});

	test("an empty one with the mission on is kept, not changed", () => {
		const servers = world(
			server("a"),
			server("b", { map: "mvm_decoy", mission: "advanced" })
		);
		expect(chooseServer(servers, ask(), [], first)).toMatchObject({
			change: false,
			hold: true,
			serverId: "b",
		});
	});

	test("never one with players, an event, a holder or a failed try", () => {
		const no = (over: Partial<ChallengeServer>, asked: Partial<Ask> = {}) =>
			chooseServer(world(server("a", over)), ask(asked), [], first);
		expect(no({ empty: false })).toBeNull();
		expect(no({ busy: true })).toBeNull();
		expect(no({}, { tried: new Set(["a"]) })).toBeNull();
		const held = [{ partyId: null, serverId: "a" }];
		expect(chooseServer(world(server("a")), ask(), held, first)).toBeNull();
	});

	test("a mission outside the server's pool is not run there", () => {
		const missions = new Map([["mvm_decoy", ["mvm_decoy"]]]);
		const servers = world(server("a", { missions }));
		expect(chooseServer(servers, ask(), [], first)).toBeNull();
		expect(canRun(servers, ADVANCED)).toBe(false);
	});

	test("the party of the holder joins them, a stranger does not", () => {
		const servers = world(
			server("a", { map: "mvm_decoy", mission: "advanced" })
		);
		const held = [{ partyId: "p", serverId: "a" }];
		const got = chooseServer(servers, ask({ partyId: "p" }), held, first);
		expect(got).toMatchObject({ hold: false, serverId: "a" });
		expect(
			chooseServer(servers, ask({ partyId: "q" }), held, first)
		).toBeNull();
		expect(chooseServer(servers, ask(), held, first)).toBeNull();
	});

	test("a contract for a map takes any mission of it", () => {
		const target = mapRule("mvm_decoy");
		expect(
			chooseServer(world(server("a")), ask({ target }), [], first)
		).toEqual({
			change: true,
			hold: true,
			map: "mvm_decoy",
			mission: null,
			serverId: "a",
		});
		const never = mapRule("mvm_decoy", ["mvm_decoy"]);
		expect(canRun(world(server("a")), never)).toBe(false);
	});

	test("a name that is no plain file name never becomes a command", () => {
		const bad = "mvm_x;quit";
		const servers = world(
			server("a", { maps: [bad], missions: new Map([[bad, [bad]]]) })
		);
		expect(
			chooseServer(servers, ask({ target: mapRule(bad) }), [], first)
		).toBeNull();
	});
});

describe("the line", () => {
	const at = (second: number) =>
		new Date(Date.UTC(2026, 11, 24, 12, 0, second));
	const early = { ...ask(), id: "early", joinedAt: at(1) };
	const late = { ...ask(), id: "late", joinedAt: at(2) };

	test("one free server goes to who waited longest", () => {
		const servers = world(server("a"));
		const get = (id: string) =>
			chooseInLine(servers, [late, early], id, [], first);
		expect(get("early")?.serverId).toBe("a");
		expect(get("late")).toBeNull();
		expect(placeInLine([late, early], late.joinedAt)).toBe(2);
	});

	test("who waits for something else does not hold it up", () => {
		const other = { ...early, target: mission("mvm_rottenburg", "x") };
		const got = chooseInLine(
			world(server("a")),
			[other, late],
			"late",
			[],
			first
		);
		expect(got?.serverId).toBe("a");
	});
});

describe("changeStep", () => {
	const now = new Date("2026-12-24T12:00:00Z");
	const ago = (ms: number) => new Date(now.getTime() - ms);
	const change = (over: Partial<Change> = {}): Change => ({
		answer: null,
		map: "mvm_decoy",
		mission: "mvm_decoy_advanced",
		sentAt: ago(5000),
		since: ago(5000),
		...over,
	});
	const next = (over: Partial<Change>, on?: Partial<ChallengeServer>) =>
		changeStep(change(over), server("a", on), now);

	test("loaded once map and mission are both on", () => {
		const answer = "changing" as const;
		expect(next({ answer })).toBe("wait");
		expect(next({ answer }, { map: "mvm_decoy" })).toBe("wait");
		expect(next({ answer }, { map: "mvm_decoy", mission: "advanced" })).toBe(
			"loaded"
		);
	});

	test("a server that says no, or nothing in time, is given up", () => {
		expect(next({ answer: "busy" })).toBe("busy");
		expect(next({ answer: "refused" })).toBe("failed");
		expect(next({ answer: "expired" })).toBe("failed");
		const silent = COMMAND_MS + FETCH_AGAIN_MS + 1;
		expect(next({ sentAt: ago(silent), since: ago(silent) })).toBe("failed");
		const answer = "changing" as const;
		expect(next({ answer, sentAt: ago(LOAD_MS + 1) })).toBe("failed");
	});

	test("a map that downloads is asked for again, not for ever", () => {
		const answer = "fetching" as const;
		expect(next({ answer })).toBe("wait");
		expect(next({ answer, sentAt: ago(FETCH_AGAIN_MS) })).toBe("send");
		expect(next({ answer, since: ago(FETCH_MS + 1) })).toBe("failed");
	});
});

describe("readyStep", () => {
	const now = new Date("2026-12-24T12:00:00Z");
	const kept = {
		map: "mvm_decoy",
		mission: "mvm_decoy_advanced",
		reservedUntil: new Date(now.getTime() + 1000),
		steamId: "7",
	};
	const on = { map: "mvm_decoy", mission: "advanced" };

	test("waits, ends in time, and sees them arrive", () => {
		expect(readyStep(kept, server("a", on), now)).toBe("wait");
		const here = server("a", { ...on, playing: new Set(["7"]) });
		expect(readyStep(kept, here, now)).toBe("arrived");
		expect(
			readyStep({ ...kept, reservedUntil: now }, server("a", on), now)
		).toBe("expired");
	});

	test("waits while they load in on the last seat (#4040)", () => {
		const last = server("a", { ...on, free: 0, full: false });
		expect(readyStep(kept, last, now)).toBe("wait");
	});

	test("lost when the server is down, full or on another mission", () => {
		expect(readyStep(kept, undefined, now)).toBe("lost");
		expect(readyStep(kept, server("a", { ...on, full: true }), now)).toBe(
			"lost"
		);
		expect(readyStep(kept, server("a"), now)).toBe("lost");
	});
});
