import { describe, expect, test } from "bun:test";
import type { ChatAuthor } from "@hype/contracts/chat";
import { CHAT_TYPING_VISIBLE_SECONDS } from "@hype/contracts/chat-limits";

import {
	addTypist,
	afterFailure,
	applyPresence,
	dropTypist,
	laterId,
	liveTypists,
	parseData,
	STREAM_CHECK_MS,
	STREAM_FAILURES_BEFORE_FALLBACK,
	STREAM_IDLE_MS,
	STREAM_WAKE_GAP_MS,
	streamLoss,
	streamRetryDelay,
	streamStale,
	streamUrl,
	typingLabel,
} from "./chat-stream";

const author = (steamId: string, name = steamId) =>
	({ name, steamId }) as ChatAuthor;

describe("stream url and data", () => {
	test("channel is encoded, cursor only when known", () => {
		expect(streamUrl("1.2.3.4:27015", null)).toBe(
			"/api/chat/stream?channel=1.2.3.4%3A27015&viewer=1"
		);
		expect(streamUrl("global", "b1.42")).toBe(
			"/api/chat/stream?channel=global&viewer=1&live=b1.42"
		);
	});

	test("the channel list asks for the message lines only", () => {
		expect(streamUrl("global", null, true)).toBe(
			"/api/chat/stream?channel=global&list=1"
		);
	});

	test("bad JSON is dropped, not thrown", () => {
		expect(parseData<{ id: string }>('{"id":"a"}')).toEqual({ id: "a" });
		expect(parseData("{nope")).toBeNull();
		expect(parseData(undefined)).toBeNull();
	});

	test("refused readers come back spread out, not together", () => {
		expect(streamRetryDelay(false, 0)).toBe(1500);
		expect(streamRetryDelay(false, 0.5)).toBe(3000);
		expect(streamRetryDelay(false, 1)).toBe(4500);
		expect(streamRetryDelay(true, 0)).toBe(30_000);
		expect(streamRetryDelay(true, 1)).toBe(60_000);
	});

	test("falls back to polling only after repeated failures", () => {
		for (let n = 1; n < STREAM_FAILURES_BEFORE_FALLBACK; n += 1) {
			expect(afterFailure(n)).toEqual({
				fallback: false,
				status: "connecting",
			});
		}
		expect(afterFailure(STREAM_FAILURES_BEFORE_FALLBACK)).toEqual({
			fallback: true,
			status: "fallback",
		});
		// A failed try from the fallback leaves it there: the polls go on.
		expect(afterFailure(STREAM_FAILURES_BEFORE_FALLBACK + 1)).toEqual({
			fallback: true,
			status: "fallback",
		});
	});
});

describe("dead connections", () => {
	const now = 10_000_000;

	test("pings keep a stream trusted", () => {
		expect(streamStale(now - 15_000, now - STREAM_CHECK_MS, now)).toBe(false);
		expect(streamStale(now - STREAM_IDLE_MS, null, now)).toBe(false);
	});

	test("silence past the idle limit means a dead stream", () => {
		expect(streamStale(now - STREAM_IDLE_MS - 1, null, now)).toBe(true);
	});

	test("a late check means the device slept", () => {
		expect(streamStale(now - 1000, now - STREAM_WAKE_GAP_MS - 1, now)).toBe(
			true
		);
	});

	test("silence while awake is a failed stream, silence after sleep is not", () => {
		const silent = now - STREAM_IDLE_MS - 1;
		expect(streamLoss(silent, now - STREAM_CHECK_MS, now)).toBe("silent");
		expect(streamLoss(silent, now - STREAM_WAKE_GAP_MS - 1, now)).toBe("slept");
		expect(streamLoss(now - 15_000, now - STREAM_CHECK_MS, now)).toBeNull();
	});
});

describe("typing", () => {
	const now = 1_000_000;

	test("adds, refreshes and expires", () => {
		let list = addTypist([], { name: "Ana", steamId: "1" }, now, "9");
		expect(list).toEqual([
			{
				name: "Ana",
				steamId: "1",
				until: now + CHAT_TYPING_VISIBLE_SECONDS * 1000,
			},
		]);
		list = addTypist(list, { name: "Ana", steamId: "1" }, now + 1000, "9");
		expect(list).toHaveLength(1);
		expect(list[0]?.until).toBe(
			now + 1000 + CHAT_TYPING_VISIBLE_SECONDS * 1000
		);
		expect(
			liveTypists(list, now + 1000 + CHAT_TYPING_VISIBLE_SECONDS * 1000)
		).toEqual([]);
	});

	test("never shows the viewer", () => {
		expect(addTypist([], { name: "Me", steamId: "9" }, now, "9")).toEqual([]);
	});

	test("a message removes its author's notice", () => {
		const list = addTypist([], { name: "Ana", steamId: "1" }, now, null);
		expect(dropTypist(list, "1")).toEqual([]);
		expect(dropTypist(list, "2")).toBe(list);
	});

	test("labels", () => {
		const t = (name: string) => ({ name, steamId: name, until: 0 });
		expect(typingLabel([])).toBeNull();
		expect(typingLabel([t("Ana")])).toBe("Ana is typing…");
		expect(typingLabel([t("Ana"), t("Bo")])).toBe("Ana and Bo are typing…");
		expect(typingLabel([t("Ana"), t("Bo"), t("Cy")])).toBe(
			"Ana, Bo and 1 other are typing…"
		);
		expect(typingLabel([t("Ana"), t("Bo"), t("Cy"), t("Di")])).toBe(
			"Ana, Bo and 2 others are typing…"
		);
	});
});

describe("players and cursors", () => {
	test("join adds once, leave removes", () => {
		const a = author("1");
		let players = applyPresence([], { author: a, kind: "join" });
		expect(players).toEqual([a]);
		expect(applyPresence(players, { author: a, kind: "join" })).toBe(players);
		players = applyPresence(players, { author: a, kind: "leave" });
		expect(players).toEqual([]);
		expect(applyPresence(players, { author: a, kind: "leave" })).toBe(players);
	});

	test("in Global a join adds, leaving a server keeps the member", () => {
		const a = author("1");
		const players = applyPresence([], { author: a, kind: "join" }, true);
		expect(players).toEqual([a]);
		expect(applyPresence(players, { author: a, kind: "leave" }, true)).toBe(
			players
		);
	});

	test("a hop or a combined line does not say who is here", () => {
		const a = author("1");
		expect(applyPresence([], { author: a, kind: "hop" })).toEqual([]);
		expect(applyPresence([], { author: a, count: 5, kind: "join" })).toEqual(
			[]
		);
		expect(applyPresence([a], { author: a, count: 5, kind: "leave" })).toEqual([
			a,
		]);
	});

	test("somebody who opened the chat on the website is no player (#842)", () => {
		const line = { author: author("1"), kind: "join", web: true } as const;
		expect(applyPresence([], line)).toEqual([]);
	});

	test("cursor only moves forward", () => {
		const older = "65a000000000000000000001";
		const newer = "65a000000000000000000002";
		expect(laterId(null, older)).toBe(older);
		expect(laterId(older, newer)).toBe(newer);
		expect(laterId(newer, older)).toBe(newer);
	});
});
