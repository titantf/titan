import { expect, test } from "bun:test";

import {
	type Entry,
	hasEnoughNew,
	mergeEntries,
	withGap,
	withSeen,
} from "./feed-entries";
import type { FeedPost, ThreadCard } from "./types";

const at = (minute: number) =>
	new Date(Date.UTC(2027, 0, 10, 12, minute)).toISOString();
const post = (minute: number, by = "ana", extra: object = {}) =>
	({
		author: { id: by },
		createdAt: at(minute),
		id: `p${minute}`,
		...extra,
	}) as FeedPost;
const news = (minute: number) =>
	post(minute, "bot", { news: { title: "A headline" } });
const thread = (minute: number, by = "ana") =>
	({
		author: { id: by },
		createdAt: at(minute),
		id: `t${minute}`,
	}) as ThreadCard;
const list = (...posts: FeedPost[]) => mergeEntries(posts, [], false);
/** The rows in short: the minute of a post, or the mark. */
const rows = (entries: Entry[]) =>
	entries.map((entry) =>
		entry.kind === "mark" ? entry.mark : new Date(entry.at).getUTCMinutes()
	);

test("threads stand between the posts by their time, each once", () => {
	const posts = [post(9), post(5)];
	const threads = [thread(7), thread(7)];
	expect(rows(mergeEntries(posts, threads, false))).toEqual([9, 7, 5]);
	expect(rows(mergeEntries([post(5), post(9)], threads, true))).toEqual([5, 9]);
});

test("the line stands between what is new and what was seen", () => {
	const entries = list(post(9), post(8), post(5), post(4));
	expect(rows(withSeen(entries, at(5), "me"))).toEqual([9, 8, "seen", 5, 4]);
	// The newest post that was seen is gone.
	expect(rows(withSeen(entries, at(6), "me"))).toEqual([9, 8, "seen", 5, 4]);
});

test("no line without new posts above it or old ones below", () => {
	const entries = list(post(9), post(8));
	expect(withSeen(entries, undefined, "me")).toBe(entries);
	expect(withSeen(entries, at(9), "me")).toBe(entries);
	expect(withSeen(entries, at(1), "me")).toBe(entries);
	const own = list(post(9, "me"), post(8));
	expect(withSeen(own, at(8), "me")).toBe(own);
});

test("a gap stands above the place, and no line right under it", () => {
	const gapped = withGap(list(post(9), post(8)), list(post(3), post(2)), at(3));
	expect(rows(gapped)).toEqual([9, 8, "gap", 3, 2]);
	expect(withSeen(gapped, at(5), "me")).toBe(gapped);
	expect(rows(withSeen(gapped, at(8), "me"))).toEqual([
		9,
		"seen",
		8,
		"gap",
		3,
		2,
	]);
	expect(rows(withGap([], list(post(3)), at(3)))).toEqual([3]);
});

test("the button needs five new rows", () => {
	const enough = (entries: Entry[], more = false, pending: FeedPost[] = []) =>
		hasEnoughNew(entries, { more, pending, seen: at(1), viewerId: "me" });
	const four = [post(9), post(8), post(7), post(6)];
	expect(enough(list(...four, post(1)))).toBe(false);
	expect(enough(list(...four, post(5), post(1)))).toBe(true);
	// The reader's own post is not new to them.
	expect(enough(list(...four, post(5, "me"), post(1)))).toBe(false);
	// What came in since the page opened counts too.
	expect(enough(list(...four, post(1)), false, [post(10)])).toBe(true);
	// A folded run of news is one row.
	const run = [news(12), news(11), news(10), news(9), news(8)];
	expect(enough(list(...run, post(1)))).toBe(false);
	expect(
		enough(list(...run, ...[7, 6, 5, 4].map((m) => post(m)), post(1)))
	).toBe(true);
});

test("all that is loaded is new: the rest may be too", () => {
	const some = { pending: [], seen: at(1), viewerId: "me" };
	expect(hasEnoughNew(list(post(9)), { ...some, more: true })).toBe(true);
	expect(hasEnoughNew(list(post(9)), { ...some, more: false })).toBe(false);
	expect(hasEnoughNew([], { ...some, more: true })).toBe(false);
});
