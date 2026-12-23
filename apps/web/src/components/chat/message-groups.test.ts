import { describe, expect, test } from "bun:test";
import type { ChatMapChange, ChatPresence } from "@hype/contracts/chat";
import { author, message } from "./chat-test-fixtures";

import {
	bubblePosition,
	byTime,
	type Entry,
	freshEntries,
	GROUP_GAP_MS,
	groupEntries,
	messageEntry,
	originText,
	presenceText,
	unseenEvents,
	unseenMaps,
	withoutAuthors,
} from "./message-groups";

const ids = (entries: Entry[]) =>
	groupEntries(entries).map((g) =>
		g.kind === "msgs" ? g.msgs.map((m) => m.id) : g.kind
	);

const event = (
	id: string,
	overrides: Partial<ChatPresence> = {}
): ChatPresence => ({
	at: new Date(60_000).toISOString(),
	author: author("a"),
	id,
	kind: "join",
	serverName: "HK x1000",
	...overrides,
});

describe("players blocked while the channel is open", () => {
	test("their messages leave, everyone else's and other lines stay", () => {
		const a = message("a", 0);
		const b = message("b", 1);
		const lines: Entry[] = [
			messageEntry(a),
			messageEntry(b),
			{ id: "marker", kind: "marker" },
		];
		const left = withoutAuthors(lines, new Set([a.author.steamId]));
		expect(left.map((e) => e.id)).toEqual([b.id, "marker"]);
		// Unblocked: the same lines are back in their place.
		expect(withoutAuthors(lines, new Set())).toBe(lines);
	});

	test("their join and leave lines leave too, a combined line stays", () => {
		const lines = unseenEvents(
			[event("1", { author: author("a") }), event("2", { count: 5 })],
			new Set()
		);
		expect(withoutAuthors(lines, new Set(["a"])).map((e) => e.id)).toEqual([
			"ev:2",
		]);
	});
});

describe("join, leave and hop lines (titantf/titan#1569)", () => {
	test("say what happened, with the server where it is not clear", () => {
		expect(presenceText(event("1"))).toBe("joined HK x1000");
		expect(presenceText(event("1", { kind: "leave", serverName: null }))).toBe(
			"left"
		);
		expect(presenceText(event("1", { from: "SG x10", kind: "hop" }))).toBe(
			"moved from SG x10 to HK x1000"
		);
	});

	test("each one shows once, wherever it was read", () => {
		const seen = new Set<string>();
		expect(unseenEvents([event("1")], seen)).toHaveLength(1);
		expect(unseenEvents([event("1"), event("2")], seen)).toHaveLength(1);
		expect(unseenEvents(undefined, seen)).toEqual([]);
	});
});

describe("bubble groups", () => {
	test("consecutive messages of one author form one group", () => {
		const a1 = message("a", 0);
		const a2 = message("a", 1);
		const b1 = message("b", 2);
		const a3 = message("a", 3);
		expect(ids([a1, a2, b1, a3].map(messageEntry))).toEqual([
			[a1.id, a2.id],
			[b1.id],
			[a3.id],
		]);
	});

	test("the viewer's own messages go right, everyone else's left", () => {
		const groups = groupEntries([
			messageEntry(message("me", 0, { mine: true })),
			messageEntry(message("b", 1)),
		]);
		expect(groups.map((g) => (g.kind === "msgs" ? g.side : null))).toEqual([
			"own",
			"other",
		]);
	});

	test("a pause longer than the gap starts a new group", () => {
		const a1 = message("a", 0);
		const a2 = message("a", GROUP_GAP_MS / 60_000);
		const a3 = message("a", GROUP_GAP_MS / 60_000 + 6);
		expect(ids([a1, a2, a3].map(messageEntry))).toEqual([
			[a1.id, a2.id],
			[a3.id],
		]);
	});

	test("a change of server or of web/game splits the group (its origin chip)", () => {
		const web = message("a", 0, { serverName: "", web: true });
		const game = message("a", 1, { serverName: "Titan #1", web: false });
		const other = message("a", 2, { serverName: "Titan #2", web: false });
		expect(ids([web, game, other].map(messageEntry))).toHaveLength(3);
	});

	test("join lines and the unread marker break groups and stay in place", () => {
		const a1 = message("a", 0);
		const a2 = message("a", 1);
		const marker: Entry = { id: "marker:1", kind: "marker" };
		const ev: Entry = {
			ev: {
				at: new Date(0).toISOString(),
				author: a1.author,
				id: "e1",
				kind: "join",
				serverName: "Titan #1",
			},
			id: "ev:e1",
			kind: "event",
		};
		expect(ids([messageEntry(a1), marker, messageEntry(a2), ev])).toEqual([
			[a1.id],
			"marker",
			[a2.id],
			"event",
		]);
	});

	test("does not change the entries it is given", () => {
		const entries = [message("a", 0), message("a", 1)].map(messageEntry);
		const before = JSON.stringify(entries);
		groupEntries(entries);
		groupEntries(entries);
		expect(JSON.stringify(entries)).toBe(before);
	});
});

describe("bubble corners", () => {
	test("single, first, middle and last", () => {
		expect(bubblePosition(0, 1)).toBe("single");
		expect(bubblePosition(0, 3)).toBe("first");
		expect(bubblePosition(1, 3)).toBe("middle");
		expect(bubblePosition(2, 3)).toBe("last");
		expect(bubblePosition(1, 2)).toBe("last");
	});
});

describe("origin chip", () => {
	test("the server only in Global, Web for website messages", () => {
		const game = message("a", 0, { serverName: "Titan #1", web: false });
		const web = message("a", 0, { serverName: "Titan #1", web: true });
		expect(originText(game, true)).toBe("Titan #1");
		expect(originText(game, false)).toBe("");
		expect(originText(web, true)).toBe("Titan #1 · Web");
		expect(originText(web, false)).toBe("Web");
	});
});

describe("map change markers", () => {
	const change = (id: string, minute: number): ChatMapChange => ({
		at: new Date(minute * 60_000).toISOString(),
		id,
		map: "pl_upward",
		mode: "Payload",
		thumbnail: null,
	});

	test("sit between the messages by time and split their groups", () => {
		const a1 = message("a", 0);
		const a2 = message("a", 2);
		const seen = new Set<string>();
		const entries = byTime([
			...[a1, a2].map(messageEntry),
			...unseenMaps([change("x", 1)], seen),
		]);
		expect(ids(entries)).toEqual([[a1.id], "map", [a2.id]]);
	});

	test("each marker shows once, also when a poll repeats it", () => {
		const seen = new Set<string>();
		const poll = {
			cursor: { after: null, before: null, eventsAfter: null },
			emotes: {},
			events: [],
			hasMore: false,
			items: [message("a", 3)],
			maps: [change("y", 2)],
		};
		expect(freshEntries(poll, seen).map((e) => e.kind)).toEqual(["map", "msg"]);
		expect(freshEntries(poll, seen)).toEqual([]);
		expect(unseenMaps(undefined, seen)).toEqual([]);
	});
});
