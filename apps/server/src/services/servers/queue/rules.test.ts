// The server queue's rules (#510) without a database.
import { describe, expect, test } from "bun:test";

import {
	alreadyPlaying,
	matchEnd,
	mayLeave,
	planMatches,
	QUEUE_FRESH_MS,
	type QueueRow,
	type QueueServer,
	waitingInfo,
} from "./rules";

const NOW = new Date("2026-12-24T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const server = (
	id: string,
	{
		connecting = 0,
		people = 0,
		slots = 24,
		...over
	}: Partial<QueueServer> & { slots?: number }
): QueueServer => ({
	complete: true,
	connecting,
	connectUrl: `steam://connect/${id}`,
	free: slots - people - connecting,
	held: false,
	id,
	kept: 0,
	map: "Dustbowl",
	name: `Server ${id}`,
	need: 5,
	packed: people >= slots,
	people,
	playing: new Set(),
	plusOnly: people >= slots,
	...over,
});

const worldOf = (...servers: QueueServer[]) =>
	new Map(servers.map((one) => [one.id, one]));

/** Player `n` has waited `n` seconds less than player 0. */
const row = (n: number, over: Partial<QueueRow> = {}): QueueRow => ({
	joinedAt: ago(600_000 - n * 1000),
	matchId: null,
	partyId: null,
	partyLeader: null,
	reservedUntil: null,
	seenAt: NOW,
	serverId: null,
	serverIds: ["a"],
	steamId: `p${n}`,
	...over,
});

const kept = (n: number, serverId: string, over: Partial<QueueRow> = {}) =>
	row(n, {
		matchId: "m",
		reservedUntil: ago(-60_000),
		serverId,
		...over,
	});

const rows = (count: number, over: Partial<QueueRow> = {}) =>
	Array.from({ length: count }, (_, n) => row(n, over));

describe("planMatches", () => {
	test("an empty server waits for enough players, then takes them all", () => {
		const world = worldOf(server("a", {}));
		expect(planMatches(world, rows(4), NOW)).toEqual([]);
		expect(planMatches(world, rows(5), NOW)).toEqual([
			{ serverId: "a", steamIds: ["p0", "p1", "p2", "p3", "p4"] },
		]);
	});
	test("people on the server count for the start", () => {
		const world = worldOf(server("a", { people: 3 }));
		expect(planMatches(world, rows(1), NOW)).toEqual([]);
		expect(planMatches(world, rows(2), NOW)).toHaveLength(1);
	});
	test("a game that is on takes a player at once", () => {
		const world = worldOf(server("a", {}), server("b", { people: 9 }));
		expect(
			planMatches(world, [row(0, { serverIds: ["a", "b"] })], NOW)
		).toEqual([{ serverId: "b", steamIds: ["p0"] }]);
	});
	test("never more than the free seats, the longest wait first", () => {
		const world = worldOf(server("a", { people: 22 }));
		const waiting = [row(3), row(1), row(2), kept(0, "a")];
		expect(planMatches(world, waiting, NOW)).toEqual([
			{ serverId: "a", steamIds: ["p1"] },
		]);
	});
	test("seats kept by Challenge now are not given out again (#4041)", () => {
		const two = [row(1), row(2)];
		const seated = (over: Partial<QueueServer>) =>
			planMatches(worldOf(server("a", { people: 22, ...over })), two, NOW);
		expect(seated({})).toHaveLength(2);
		expect(seated({ kept: 1 })).toEqual([{ serverId: "a", steamIds: ["p1"] }]);
		// The one who comes loads in: one seat, not two.
		expect(seated({ connecting: 1, kept: 1 })).toEqual([
			{ serverId: "a", steamIds: ["p1"] },
		]);
		expect(seated({ held: true, kept: 1, people: 0 })).toEqual([]);
		expect(
			waitingInfo(
				worldOf(server("a", { held: true, kept: 1 })),
				[row(1)],
				"p1",
				NOW
			)
		).toEqual({ needed: 0, party: 1, waitingFor: "seat" });
	});
	test("a matched player who loads in takes one seat, not two", () => {
		const places = Array.from({ length: 6 }, (_, n) => kept(n, "a"));
		const next = [6, 7, 8, 9, 10].map((n) => row(n));
		const seatedWith = (connecting: number) =>
			planMatches(
				worldOf(server("a", { connecting, slots: 10 })),
				[...places, ...next],
				NOW
			).flatMap((match) => match.steamIds);
		// Nobody, some or all of the six are loading: four seats are left.
		for (const connecting of [0, 2, 6]) {
			expect(seatedWith(connecting)).toEqual(["p6", "p7", "p8", "p9"]);
		}
		// Two strangers load in as well.
		expect(seatedWith(8)).toEqual(["p6", "p7"]);
	});
	test("a closed page does not start a game", () => {
		const world = worldOf(server("a", {}));
		const gone = row(9, { seenAt: ago(QUEUE_FRESH_MS + 1) });
		expect(planMatches(world, [...rows(4), gone], NOW)).toEqual([]);
	});
	test("a party goes together or waits", () => {
		const party = { partyId: "x", partyLeader: "p0" };
		const both = [row(0, party), row(1, party)];
		expect(
			planMatches(worldOf(server("a", { people: 23 })), both, NOW)
		).toEqual([]);
		expect(
			planMatches(worldOf(server("a", { people: 22 })), both, NOW)
		).toEqual([{ serverId: "a", steamIds: ["p0", "p1"] }]);
	});
	test("an invited player follows the leader, not the fullest server", () => {
		const world = worldOf(
			server("a", { people: 6, playing: new Set(["boss"]) }),
			server("b", { people: 12 })
		);
		const invited = row(0, {
			partyId: "x",
			partyLeader: "boss",
			serverIds: ["a", "b"],
		});
		expect(planMatches(world, [invited], NOW)).toEqual([
			{ serverId: "a", steamIds: ["p0"] },
		]);
	});
	test("a member who never came does not send the party after them", () => {
		const party = { partyId: "x", partyLeader: "p0" };
		const late = kept(1, "a", { ...party, reservedUntil: ago(1) });
		const world = worldOf(server("a", {}));
		expect(planMatches(world, [row(0, party), late], NOW)).toEqual([]);
		// Still on the way, or there: the leader follows.
		const follows = [{ serverId: "a", steamIds: ["p0"] }];
		expect(
			planMatches(world, [row(0, party), kept(1, "a", party)], NOW)
		).toEqual(follows);
		const there = worldOf(server("a", { people: 1, playing: new Set(["p1"]) }));
		expect(planMatches(there, [row(0, party), late], NOW)).toEqual(follows);
	});
	test("a party joins its leader on a server that waits for players", () => {
		const party = { partyId: "x", partyLeader: "p0", serverIds: ["a", "b"] };
		const three = rows(3, party);
		const on = (people: number, steamId = "p0") =>
			worldOf(
				server("a", { people, playing: new Set([steamId]) }),
				server("b", {})
			);
		const together = [{ serverId: "a", steamIds: ["p0", "p1", "p2"] }];
		expect(planMatches(on(1), three, NOW)).toEqual(together);
		// Two seats for the two who are not there; one is too few.
		expect(planMatches(on(22), three, NOW)).toEqual(together);
		expect(planMatches(on(23), three, NOW)).toEqual([]);
		// Another member is there: only when the party makes a game.
		expect(planMatches(on(2, "p1"), three, NOW)).toEqual([]);
		expect(planMatches(on(3, "p1"), three, NOW)).toEqual(together);
	});
	test("somebody seated on one of their servers starts no other", () => {
		const world = worldOf(
			server("a", { people: 1, playing: new Set(["p0"]) }),
			server("b", {})
		);
		const all = rows(5, { serverIds: ["a", "b"] });
		expect(planMatches(world, all, NOW)).toEqual([
			{ serverId: "a", steamIds: ["p1", "p2", "p3", "p4"] },
		]);
	});
});

test("a member leaves on their own only when the leader does not wait", () => {
	const party = { partyId: "x", partyLeader: "p0" };
	const [leader, friend] = [row(0, party), row(1, party)];
	expect(mayLeave(row(1), [leader, row(1)])).toBe(true);
	expect(mayLeave(leader, [leader, friend])).toBe(true);
	expect(mayLeave(friend, [leader, friend])).toBe(false);
	expect(mayLeave(friend, [friend])).toBe(true);
	expect(mayLeave(friend, [kept(0, "a", party), friend])).toBe(true);
});

describe("waitingInfo", () => {
	test("says how many are missing, whether seats are, or every server", () => {
		const info = (world: Map<string, QueueServer>, list: QueueRow[]) =>
			waitingInfo(world, list, "p0", NOW);
		expect(info(worldOf(server("a", { people: 1 })), rows(2))).toEqual({
			needed: 2,
			party: 1,
			waitingFor: "players",
		});
		expect(info(worldOf(server("a", { people: 24 })), rows(1))).toEqual({
			needed: 0,
			party: 1,
			waitingFor: "seat",
		});
		expect(info(worldOf(), rows(1)).waitingFor).toBe("server");
	});
	test("the player on the server hears the same number", () => {
		const world = worldOf(server("a", { people: 1, playing: new Set(["p0"]) }));
		expect(waitingInfo(world, rows(3), "p0", NOW).needed).toBe(2);
		expect(waitingInfo(world, rows(3), "p1", NOW).needed).toBe(2);
	});
});

describe("a kept place", () => {
	const end = (
		one: QueueServer | null,
		over: Partial<QueueRow> = {},
		plus = false
	) => matchEnd(kept(0, "a", over), one ? worldOf(one) : worldOf(), NOW, plus);

	test("ends on arrival, too late, or with a lost server", () => {
		expect(end(server("a", { people: 3 }))).toBeNull();
		expect(end(server("a", { playing: new Set(["p0"]) }))).toBe("arrived");
		expect(end(server("a", {}), { reservedUntil: ago(1) })).toBe("expired");
		expect(end(null)).toBe("lost");
		expect(end(server("a", { people: 24 }))).toBe("lost");
	});
	test("a full server with a late player list may have the player", () => {
		expect(end(server("a", { complete: false, people: 24 }))).toBeNull();
	});
	test("only Titan+ seats left: lost, but not for a member", () => {
		const last = { people: 9, plusOnly: true, slots: 10 };
		expect(end(server("a", last))).toBe("lost");
		expect(end(server("a", last), {}, true)).toBeNull();
		// The one who is loading in may be them.
		expect(end(server("a", { ...last, connecting: 1 }))).toBeNull();
		expect(end(server("a", { ...last, complete: false }))).toBeNull();
		expect(end(server("a", { ...last, people: 10 }), {}, true)).toBe("lost");
	});
	test("already in a game of the playlist", () => {
		const playing = new Set(["p0"]);
		const on = (people: number) =>
			alreadyPlaying(row(0), worldOf(server("a", { people, playing })))?.id;
		expect([on(6), on(2)]).toEqual(["a", undefined]);
	});
});
