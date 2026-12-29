// A party in the server queue ends up on one server (#510, #2202): what is
// left for the members when some of them are there and it is full.
import { describe, expect, test } from "bun:test";

import {
	partyStillWaits,
	planMatches,
	type QueueRow,
	type QueueServer,
	waitingInfo,
} from "./rules";

const NOW = new Date("2026-12-24T12:00:00Z");
const at = (ms: number) => new Date(NOW.getTime() + ms);

/** A server for 24 with a game on, and who of the party is on it. */
const server = (
	id: string,
	people: number,
	...playing: string[]
): QueueServer => ({
	complete: true,
	connecting: 0,
	connectUrl: `steam://connect/${id}`,
	free: 24 - people,
	held: false,
	id,
	kept: 0,
	map: "Dustbowl",
	name: `Server ${id}`,
	need: 5,
	packed: people >= 24,
	people,
	playing: new Set(playing),
	plusOnly: people >= 24,
});

const worldOf = (...servers: QueueServer[]) =>
	new Map(servers.map((one) => [one.id, one]));

const row = (steamId: string, over: Partial<QueueRow> = {}): QueueRow => ({
	joinedAt: at(-60_000),
	matchId: null,
	partyId: "x",
	partyLeader: "boss",
	partyMembers: ["boss", "p1", "p2"],
	reservedUntil: null,
	seenAt: NOW,
	serverId: null,
	serverIds: ["a", "b"],
	steamId,
	...over,
});
const kept = (steamId: string, serverId: string, ms = 60_000) =>
	row(steamId, { matchId: "m", reservedUntil: at(ms), serverId });

describe("some of the party arrived and the server is full", () => {
	test("a member waits for the leader's server, and gets the next seat", () => {
		const left = [row("p1")];
		const full = worldOf(server("a", 24, "boss"), server("b", 9));
		expect(planMatches(full, left, NOW)).toEqual([]);
		expect(waitingInfo(full, left, "p1", NOW)).toEqual({
			needed: 0,
			party: 1,
			waitingFor: "seat",
		});
		const room = worldOf(server("a", 23, "boss"), server("b", 9));
		expect(planMatches(room, left, NOW)).toEqual([
			{ serverId: "a", steamIds: ["p1"] },
		]);
	});

	test("the leader waits for the members' server too", () => {
		const left = [row("boss")];
		const full = worldOf(server("a", 24, "p1"), server("b", 9));
		expect(planMatches(full, left, NOW)).toEqual([]);
		const room = worldOf(server("a", 23, "p1"), server("b", 9));
		expect(planMatches(room, left, NOW)).toEqual([
			{ serverId: "a", steamIds: ["boss"] },
		]);
	});

	test("who joins while the others load in goes where they go", () => {
		const world = (people: number) =>
			worldOf(server("a", people), server("b", 9));
		const rows = [kept("boss", "a"), kept("p1", "a"), row("p2")];
		expect(planMatches(world(22), rows, NOW)).toEqual([]);
		expect(planMatches(world(21), rows, NOW)).toEqual([
			{ serverId: "a", steamIds: ["p2"] },
		]);
	});

	test("nobody is there any more: every server is open again", () => {
		const world = worldOf(server("a", 24), server("b", 9));
		expect(planMatches(world, [row("p1")], NOW)).toEqual([
			{ serverId: "b", steamIds: ["p1"] },
		]);
		// A place that lapsed keeps nobody.
		const lapsed = [kept("boss", "a", -1), row("p1")];
		expect(planMatches(world, lapsed, NOW)).toEqual([
			{ serverId: "b", steamIds: ["p1"] },
		]);
	});
});

describe("the leader waits on a full server, a member left the queue", () => {
	const rows = [row("boss"), row("p1")];
	const world = (first: number, second: number) =>
		worldOf(server("a", first, "boss"), server("b", second, "p2"));

	test("the rest get the next seat next to the leader", () => {
		// p2 left alone and plays on another server of the list.
		expect(planMatches(world(24, 24), rows, NOW)).toEqual([]);
		expect(planMatches(world(23, 24), rows, NOW)).toEqual([
			{ serverId: "a", steamIds: ["boss", "p1"] },
		]);
	});

	test("with seats on both servers the leader stays where they are", () => {
		expect(planMatches(world(23, 9), rows, NOW)).toEqual([
			{ serverId: "a", steamIds: ["boss", "p1"] },
		]);
	});

	test("who left decides nothing, wherever they play (#5030)", () => {
		for (const [first, second] of [
			[24, 24],
			[24, 9],
			[23, 24],
			[23, 9],
		] as const) {
			const gone = worldOf(server("a", first, "boss"), server("b", second));
			expect(planMatches(world(first, second), rows, NOW)).toEqual(
				planMatches(gone, rows, NOW)
			);
		}
	});
});

describe("a member who plays there already", () => {
	const world = worldOf(server("a", 23, "p1"), server("b", 9));
	const [a] = [...world.values()] as [QueueServer];

	test("stays in the queue as long as the party waits", () => {
		const own = row("p1");
		expect(partyStillWaits(own, [row("boss"), own], a)).toBe(true);
		expect(partyStillWaits(own, [own], a)).toBe(false);
		// Everybody else is on their way there.
		expect(partyStillWaits(own, [kept("boss", "a"), own], a)).toBe(false);
		expect(partyStillWaits(kept("p1", "a"), [], a)).toBe(false);
		expect(partyStillWaits(kept("p1", "b"), [], a)).toBe(true);
	});

	test("alone they are done", () => {
		const own = row("p1", { partyId: null });
		expect(partyStillWaits(own, [row("boss", { partyId: null }), own], a)).toBe(
			false
		);
	});

	test("goes along when the party goes to another server", () => {
		const rows = [row("boss"), row("p1"), row("p2")];
		expect(planMatches(world, rows, NOW)).toEqual([
			{ serverId: "b", steamIds: ["boss", "p1", "p2"] },
		]);
	});
});
