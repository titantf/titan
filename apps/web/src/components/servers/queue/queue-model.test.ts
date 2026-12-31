import { describe, expect, test } from "bun:test";
import type { ServerQueueState } from "@hype/contracts/server-queue";
import {
	clock,
	isQueued,
	queueNews,
	queueServerIds,
	searchLines,
	waitingLine,
} from "@/components/servers/queue/queue-model";
import { toRows } from "../browser-model";
import { ok, readings, server } from "../server-fixtures";

const state = (over: Partial<ServerQueueState> = {}): ServerQueueState => ({
	joinedAt: "2026-12-24T10:00:00.000Z",
	match: null,
	needed: 2,
	party: 1,
	state: "waiting",
	title: "MvM x1000",
	waitingFor: "players",
	...over,
});

const matched = (id: string, name: string) =>
	state({
		match: {
			connectUrl: "steam://connect/203.0.113.7:27015",
			id,
			map: "Coaltown",
			reservedUntil: "2026-12-24T10:04:00.000Z",
			server: name,
		},
		state: "matched",
	});

describe("queueServerIds", () => {
	const near = server(1);
	const far = server(2, { code: "DE" });
	const unknown = server(3, { code: "BR" });
	const pings = readings({ DE: ok(240), SG: ok(20) });
	const ids = (list: Parameters<typeof toRows>[0]) =>
		queueServerIds(toRows(list, pings));

	test("leaves servers with a high ping out, keeps unknown ones", () => {
		expect(ids([near, far, unknown])).toEqual([
			near.serverId,
			unknown.serverId,
		]);
	});
	test("takes the far ones when there is nothing else", () => {
		expect(ids([far])).toEqual([far.serverId]);
	});
});

describe("the bar's lines", () => {
	test("say what is missing", () => {
		expect(waitingLine({ needed: 1, waitingFor: "players" })).toBe(
			"1 more player to start"
		);
		expect(waitingLine({ needed: 3, waitingFor: "players" })).toBe(
			"3 more players to start"
		);
		expect(waitingLine({ needed: 0, waitingFor: "seat" })).toContain("No room");
		expect(waitingLine({ needed: 0, waitingFor: "server" })).toContain(
			"come back"
		);
	});
	test("clock", () => {
		expect([clock(83_400), clock(5000), clock(-1)]).toEqual([
			"1:23",
			"0:05",
			"0:00",
		]);
	});
});

describe("the card's search lines", () => {
	const now = Date.parse("2026-12-24T10:01:23.000Z");
	test("waiting: how long and for what", () => {
		expect(searchLines(state(), now)).toEqual({
			found: false,
			line: "2 more players to start",
			title: "Searching 1:23",
		});
		expect(searchLines(state({ joinedAt: null }), now).title).toBe(
			"Searching 0:00"
		);
	});
	test("matched: the server and its map", () => {
		expect(searchLines(matched("a", "MvM #1"), now)).toEqual({
			found: true,
			line: "MvM #1, Coaltown",
			title: "Match found",
		});
	});
});

describe("queueNews", () => {
	const first = matched("a", "MvM #1");

	test("a match, a wait and an arrival say nothing extra", () => {
		expect(queueNews(undefined, state())).toBeNull();
		expect(queueNews(state(), first)).toBeNull();
		expect(queueNews(first, first)).toBeNull();
		expect(queueNews(first, { ...first, state: "arrived" })).toBeNull();
	});
	test("a lost server: back in the queue, or on to another", () => {
		expect(queueNews(first, state())?.description).toContain("back in the");
		expect(queueNews(first, matched("b", "MvM #2"))).toEqual({
			description: "You go to MvM #2 instead.",
			title: "MvM #1 went down or filled up",
		});
	});
	test("too late, and already there", () => {
		expect(queueNews(first, { ...first, state: "expired" })?.title).toBe(
			"Your place on MvM #1 is free again"
		);
		expect(queueNews(undefined, { ...first, state: "arrived" })?.title).toBe(
			"You are on MvM #1 already"
		);
	});
	test("leaving is quiet", () => {
		const idle = state({ joinedAt: null, state: "idle" });
		expect(queueNews(first, idle)).toBeNull();
		expect([isQueued(idle), isQueued(first), isQueued(undefined)]).toEqual([
			false,
			true,
			false,
		]);
	});
});
