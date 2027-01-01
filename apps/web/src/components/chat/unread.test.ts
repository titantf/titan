import { describe, expect, test } from "bun:test";
import type { ChatPresence } from "@hype/contracts/chat";
import { author, message } from "@/components/chat/chat-test-fixtures";

import { type Entry, messageEntry } from "@/components/chat/message-groups";
import {
	anchorOf,
	CATCH_UP_OVERLAP_S,
	catchUpAfter,
	deletedSince,
	mergeLines,
	newestAt,
	UNREAD_DIVIDER_ID,
	unreadSince,
	withDivider,
} from "./unread";

const ids = (entries: Entry[]) => entries.map((e) => e.id);

const join = (id: string, minute: number): Entry => {
	const ev: ChatPresence = {
		at: new Date(minute * 60_000).toISOString(),
		author: author("p"),
		id,
		kind: "join",
		serverName: "Titan #1",
	};
	return { ev, id: `ev:${id}`, kind: "event" };
};

describe("merging lines", () => {
	test("new lines go at the bottom", () => {
		const a = messageEntry(message("a", 1));
		const b = messageEntry(message("b", 2));
		const c = messageEntry(message("c", 3));
		expect(ids(mergeLines([a], [c, b]))).toEqual([a.id, b.id, c.id]);
	});

	test("a late line goes where its time puts it, shown lines keep their order", () => {
		const a = messageEntry(message("a", 1));
		const c = messageEntry(message("c", 5));
		const d = messageEntry(message("d", 4));
		const late = messageEntry(message("b", 3));
		expect(ids(mergeLines([a, c, d], [late]))).toEqual([
			a.id,
			late.id,
			c.id,
			d.id,
		]);
	});

	test("join lines of a catch-up read sit between messages by time", () => {
		const a = messageEntry(message("a", 1));
		const b = messageEntry(message("b", 3));
		expect(ids(mergeLines([a, b], [join("j", 2)]))).toEqual([
			a.id,
			"ev:j",
			b.id,
		]);
	});

	test("does not change the lines it is given", () => {
		const shown = [messageEntry(message("a", 1))];
		mergeLines(shown, [messageEntry(message("b", 0))]);
		expect(shown).toHaveLength(1);
	});
});

describe("the New messages divider", () => {
	test("sits above the anchor message", () => {
		const a = message("a", 1);
		const b = message("b", 2);
		const entries = [a, b].map(messageEntry);
		expect(ids(withDivider(entries, anchorOf(b)))).toEqual([
			a.id,
			UNREAD_DIVIDER_ID,
			b.id,
		]);
	});

	test("no anchor, no divider", () => {
		const entries = [messageEntry(message("a", 1))];
		expect(withDivider(entries, null)).toBe(entries);
	});

	test("moves to the next message from someone else when its message is removed", () => {
		const gone = message("a", 2);
		const own = message("me", 3, { mine: true });
		const next = message("b", 4);
		const entries = [own, next].map(messageEntry);
		expect(ids(withDivider(entries, anchorOf(gone)))).toEqual([
			own.id,
			UNREAD_DIVIDER_ID,
			next.id,
		]);
		expect(withDivider([messageEntry(own)], anchorOf(gone))).toHaveLength(1);
	});

	test("unread on opening: messages from others after the read mark", () => {
		const old = message("a", 1);
		const own = message("me", 3, { mine: true });
		const fresh = message("b", 4);
		const entries = [old, own, fresh].map(messageEntry);
		const mark = new Date(2 * 60_000).toISOString();
		expect(unreadSince(entries, mark)).toEqual([fresh]);
		expect(newestAt(entries, null)).toBe(fresh.createdAt);
		expect(newestAt([], fresh.createdAt)).toBe(fresh.createdAt);
	});
});

describe("catch-up reads", () => {
	test("start a little before the newest message seen", () => {
		const seconds = 0x65_a0_00_00;
		const after = `${seconds.toString(16)}0123456789abcdef`;
		const from = catchUpAfter(after);
		expect(from).toHaveLength(24);
		expect(Number.parseInt(from?.slice(0, 8) ?? "", 16)).toBe(
			seconds - CATCH_UP_OVERLAP_S
		);
		expect(from?.slice(8)).toBe("0".repeat(16));
	});

	test("keep an unknown cursor as it is", () => {
		expect(catchUpAfter(null)).toBeNull();
		expect(catchUpAfter("nope")).toBe("nope");
	});
});

describe("lines deleted since an earlier read", () => {
	const lines = (...of: string[]) => of.map((id) => ({ id }));

	test("are those the newer read reaches and does not have", () => {
		const newer = { hasMore: true, items: lines("b", "d", "e") };
		expect(deletedSince(lines("a", "b", "c", "d"), newer)).toEqual(["c"]);
	});

	test("reach to the start of a channel that was read whole", () => {
		const newer = { hasMore: false, items: lines("b") };
		expect(deletedSince(lines("a", "b"), newer)).toEqual(["a"]);
		expect(deletedSince(lines("a"), { hasMore: false, items: [] })).toEqual([
			"a",
		]);
	});

	test("none when nothing changed", () => {
		const items = lines("a", "b");
		expect(deletedSince(items, { hasMore: true, items })).toEqual([]);
	});
});
