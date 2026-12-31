import { describe, expect, test } from "bun:test";
import type {
	ChatAuthor,
	ChatMapChange,
	ChatMessage,
	ChatPresence,
} from "@hype/contracts/chat";

import {
	applyPresence,
	bubblePosition,
	chatRows,
	groupMessages,
	laterId,
	membersAfter,
	messageParts,
	originText,
	presenceText,
	sameGroup,
	unseen,
	unseenMaps,
	uuidV4,
	withEmotes,
	withoutPlayers,
} from "./chat";

const HAPPY = "https://media.titan.tf/emotes/happy.webp";
const UUID_V4_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const msg = (
	id: string,
	steamId: string,
	at: string,
	extra: Partial<ChatMessage> = {}
) =>
	({
		author: { steamId },
		createdAt: at,
		id,
		mine: false,
		serverName: "",
		web: false,
		...extra,
	}) as ChatMessage;

const mapChange = (
	id: string,
	at: string,
	extra: Partial<ChatMapChange> = {}
): ChatMapChange => ({
	at,
	id,
	map: "pl_upward",
	mode: "Payload",
	thumbnail: null,
	...extra,
});

test("lines of blocked players are left out", () => {
	const lines = [
		msg("a", "1", "2026-12-12T10:01:00Z"),
		msg("b", "2", "2026-12-12T10:02:00Z"),
		msg("c", "1", "2026-12-12T10:03:00Z"),
	];
	const ids = (hidden: string[]) =>
		withoutPlayers(lines, new Set(hidden)).map((line) => line.id);
	expect(ids(["1"])).toEqual(["b"]);
	expect(ids(["3"])).toEqual(["a", "b", "c"]);
	// Nobody blocked: the same list, so nothing draws again.
	expect(withoutPlayers(lines, new Set())).toBe(lines);
});

describe("map changes", () => {
	test("a map change sits between the lines in time order and splits a run", () => {
		const change = mapChange("m1", "2026-12-12T10:01:30Z");
		const rows = chatRows(
			[
				msg("a", "1", "2026-12-12T10:01:00Z"),
				msg("b", "1", "2026-12-12T10:02:00Z"),
			],
			[],
			null,
			[change]
		);
		expect(rows.map((r) => r.kind)).toEqual(["group", "map", "group"]);
		expect(rows[1]).toEqual({ change, kind: "map" });
		// The run starts again below it, with its name line.
		const last = rows.at(-1);
		expect(last?.kind === "group" && last.group.sameAuthorAbove).toBe(false);
	});

	test("in Global the line keeps its server", () => {
		const server = {
			connectUrl: "steam://connect/203.0.113.5:27015",
			name: "HK x1000",
		};
		const change = mapChange("m1", "2026-12-12T10:01:30Z", { server });
		expect(chatRows([], [], null, [change])).toEqual([{ change, kind: "map" }]);
	});

	test("changes of an older page go above, whatever order they came in", () => {
		const newer = mapChange("m2", "2026-12-12T10:05:00Z");
		const older = mapChange("m1", "2026-12-12T09:05:00Z");
		const rows = chatRows(
			[
				msg("a", "1", "2026-12-12T09:00:00Z"),
				msg("b", "1", "2026-12-12T10:00:00Z"),
			],
			[],
			null,
			[newer, older]
		);
		expect(
			rows.map((r) => {
				if (r.kind === "map") {
					return r.change.id;
				}
				return r.kind === "group" ? r.group.id : r.kind;
			})
		).toEqual(["a", "m1", "b", "m2"]);
	});

	test("a reconnect or an overlapping page never repeats a change", () => {
		const seen = new Set<string>();
		const first = mapChange("m1", "2026-12-12T10:00:00Z");
		const second = mapChange("m2", "2026-12-12T10:30:00Z");
		expect(unseenMaps([first], seen)).toEqual([first]);
		expect(unseenMaps([first, second], seen)).toEqual([second]);
		expect(unseenMaps([second], seen)).toEqual([]);
		// Reads by an older API have no list at all.
		expect(unseenMaps(undefined, seen)).toEqual([]);
	});
});

describe("who is in the channel", () => {
	const a = { name: "A", steamId: "1" } as ChatAuthor;
	const b = { name: "B", steamId: "2" } as ChatAuthor;

	test("join and leave lines add and remove a player once", () => {
		const both = applyPresence([a], { author: b, kind: "join" }, false);
		expect(both).toEqual([a, b]);
		expect(applyPresence(both, { author: b, kind: "join" }, false)).toBe(both);
		expect(applyPresence(both, { author: a, kind: "leave" }, false)).toEqual([
			b,
		]);
	});

	test("a hop or a combined line leaves it to the member list", () => {
		expect(applyPresence([a], { author: b, kind: "hop" }, false)).toEqual([a]);
		expect(
			applyPresence([a], { author: a, count: 5, kind: "leave" }, false)
		).toEqual([a]);
	});

	test("somebody who opened the chat on the website is no player", () => {
		const line = { author: b, kind: "join", web: true } as const;
		expect(membersAfter([a], [line], undefined, false)).toEqual([a]);
	});

	test("in Global, leaving a server keeps the member until the next list", () => {
		const both = [a, b];
		expect(applyPresence(both, { author: a, kind: "leave" }, true)).toBe(both);
		expect(membersAfter(both, [], [b], true)).toEqual([b]);
	});

	test("a player who timed out without a leave line goes with the next member list", () => {
		const joined = membersAfter(
			[a],
			[{ author: b, kind: "join" }],
			undefined,
			false
		);
		expect(joined).toEqual([a, b]);
		expect(membersAfter(joined, [], [a], false)).toEqual([a]);
		// The list wins over the lines read with it.
		expect(
			membersAfter([a], [{ author: b, kind: "join" }], [a], false)
		).toEqual([a]);
		expect(membersAfter(joined, [], [], false)).toEqual([]);
	});
});

describe("chat helpers", () => {
	test("emote tokens become images, unknown tokens stay text", () => {
		expect(
			// The API keys emotes by lower-case name, without the colons.
			messageParts("hi :happy: and :nope: ok", { happy: HAPPY })
		).toEqual([
			{ text: "hi " },
			{ emote: HAPPY, text: ":happy:" },
			{ text: " and :nope: ok" },
		]);
		expect(messageParts("12:30 today", {})).toEqual([{ text: "12:30 today" }]);
		expect(messageParts(":HAPPY:", { happy: HAPPY })).toEqual([
			{ emote: HAPPY, text: ":HAPPY:" },
		]);
		// A bare word is never an emote, even when its name is one.
		expect(messageParts("happy", { happy: HAPPY })).toEqual([
			{ text: "happy" },
		]);
	});

	test("a mentioned player is a part of its own, with their name now", () => {
		const mention = { length: 5, name: "Kiwi II", start: 3, steamId: "1" };
		expect(
			messageParts("hi @kiwi :happy:", { happy: HAPPY }, [mention])
		).toEqual([
			{ text: "hi " },
			{ steamId: "1", text: "Kiwi II" },
			{ text: " " },
			{ emote: HAPPY, text: ":happy:" },
		]);
		// What the player wears comes with the name.
		const look = {
			badge: "admin" as const,
			nameColor: "ff66aa",
			plus: true,
			tags: { front: { color: "e7b53b", text: "Sir" } },
		};
		expect(messageParts("hi @kiwi", {}, [{ ...mention, ...look }])).toEqual([
			{ text: "hi " },
			{ steamId: "1", text: "Kiwi II", ...look },
		]);
		// Without a place from the API an @name is only text.
		expect(messageParts("hi @kiwi", {})).toEqual([{ text: "hi @kiwi" }]);
	});

	test("join, leave and hop lines say what happened", () => {
		expect(presenceText({ kind: "join", serverName: "HK x1000" })).toBe(
			"joined HK x1000"
		);
		expect(presenceText({ kind: "leave", serverName: null })).toBe("left");
		expect(
			presenceText({ kind: "leave", reason: "lost", serverName: null })
		).toBe("left (lost connection)");
		expect(
			presenceText({ from: "SG x10", kind: "hop", serverName: "HK x1000" })
		).toBe("moved from SG x10 to HK x1000");
		expect(presenceText({ kind: "join", serverName: null, web: true })).toBe(
			"joined the chat from the web"
		);
	});

	test("cursors keep the newest id", () => {
		expect(laterId(null, "b")).toBe("b");
		expect(laterId("6ade0002", "6ade0001")).toBe("6ade0002");
		expect(laterId("6ade0001", null)).toBe("6ade0001");
	});

	test("polls never repeat a message", () => {
		const seen = new Set(["a"]);
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		const b = msg("b", "1", "2026-12-12T10:01:00Z");
		expect(unseen([a, b], seen)).toEqual([b]);
		expect(unseen([b], seen)).toEqual([]);
	});

	test("one author, one place, within five minutes is one group", () => {
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		const groups = groupMessages([
			a,
			msg("b", "1", "2026-12-12T10:04:00Z"),
			msg("c", "2", "2026-12-12T10:05:00Z"),
			msg("d", "2", "2026-12-12T10:11:00Z"),
			msg("e", "2", "2026-12-12T10:12:00Z", { serverName: "Titan US #1" }),
			msg("f", "3", "2026-12-12T10:13:00Z", { mine: true }),
		]);
		expect(groups.map((g) => g.items.map((m) => m.id))).toEqual([
			["a", "b"],
			["c"],
			["d"],
			["e"],
			["f"],
		]);
		expect(groups.map((g) => g.own)).toEqual([
			false,
			false,
			false,
			false,
			true,
		]);
	});

	test("bubble corners follow the place in the group", () => {
		expect(bubblePosition(0, 1)).toBe("single");
		expect(bubblePosition(0, 3)).toBe("first");
		expect(bubblePosition(1, 3)).toBe("middle");
		expect(bubblePosition(2, 3)).toBe("last");
	});

	test("origin: the server in Global, and Web", () => {
		const m = msg("a", "1", "2026-12-12T10:00:00Z", {
			serverName: "Titan US #1",
			web: true,
		});
		expect(originText(m, true)).toBe("Titan US #1 · Web");
		expect(originText(m, false)).toBe("Web");
	});

	test("idempotency keys are UUID v4", () => {
		const key = uuidV4();
		expect(key).toMatch(UUID_V4_RE);
		expect(uuidV4()).not.toBe(key);
	});

	test("rows merge joins and leaves by time and place the unread marker", () => {
		const a = msg("a", "1", "2026-12-12T10:00:00Z");
		const b = msg("b", "1", "2026-12-12T10:01:00Z");
		const c = msg("c", "1", "2026-12-12T10:03:00Z");
		const join = {
			at: "2026-12-12T10:02:00Z",
			author: { name: "kiwi", steamId: "2" },
			id: "p1",
			kind: "join",
			serverName: "DE - MvM x1000",
		} as ChatPresence;
		const rows = chatRows([a, b, c], [join], "c");
		expect(rows.map((r) => r.kind)).toEqual([
			"group",
			"presence",
			"marker",
			"group",
		]);
		const [first] = rows;
		expect(
			first?.kind === "group" && first.group.items.map((m) => m.id)
		).toEqual(["a", "b"]);
		expect(chatRows([], [], null)).toEqual([]);
	});

	test("one name line per run: a pause splits the bubbles, not the name", () => {
		const rows = chatRows(
			[
				msg("a", "1", "2026-12-12T10:00:00Z"),
				msg("b", "1", "2026-12-12T10:20:00Z"),
				msg("c", "1", "2026-12-12T10:21:00Z", { serverName: "DE - MvM x1000" }),
				msg("d", "2", "2026-12-12T10:22:00Z"),
				msg("e", "2", "2026-12-12T10:40:00Z"),
			],
			[],
			"e"
		);
		const label = (row: (typeof rows)[number]) => {
			if (row.kind !== "group") {
				return row.kind;
			}
			return `${row.group.id}:${row.group.sameAuthorAbove ? "same" : "named"}`;
		};
		expect(rows.map(label)).toEqual([
			"a:named",
			"b:same",
			"c:named",
			"d:named",
			"marker",
			"e:named",
		]);
	});
});

describe("what is drawn again", () => {
	const at = "2026-01-01T10:00:00.000Z";
	const a = msg("a", "1", at);
	const b = msg("b", "2", at);

	test("a new message changes its own group only", () => {
		const before = groupMessages([a, b]);
		const after = groupMessages([a, b, msg("c", "2", at)]);
		const same = before.map((group, i) => {
			const next = after[i];
			return next !== undefined && sameGroup(group, next);
		});
		expect(after).toHaveLength(2);
		expect(same).toEqual([true, false]);
	});

	test("emotes that are known keep the same object", () => {
		const known = { happy: HAPPY };
		expect(withEmotes(known, { happy: HAPPY })).toBe(known);
		expect(withEmotes(known, {})).toBe(known);
		expect(withEmotes(known, { sad: HAPPY })).toEqual({
			happy: HAPPY,
			sad: HAPPY,
		});
	});
});
