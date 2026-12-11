// The forum's layout samples: what the forum's skeleton is measured from
// while the real threads and categories load. They are never shown: Skullet
// lays them out unseen (transparent, aria-hidden, inert) and draws a bar for
// each line of text and a block for each picture in its place. Titles,
// excerpts and names are as long as usual ones, so the bars are too.

import type { Category, ThreadListItem } from "./types";

const NO_ID = "000000000000000000000000";
const SOME_TIME = "2026-01-01T00:00:00.000Z";

const sampleId = (index: number) =>
	`${NO_ID.slice(0, -2)}${String(index).padStart(2, "0")}`;

/** Title and excerpt lengths vary like a real page of threads. */
const SHAPES: { excerpt: string; tags: number; title: string }[] = [
	{
		excerpt:
			"A usual opening post runs on for about this long before the card cuts it off, so it takes two lines on a wide screen.",
		tags: 1,
		title: "A thread title of a usual length here",
	},
	{
		excerpt: "A shorter opening post, one line.",
		tags: 2,
		title: "A longer thread title that runs on a little further",
	},
	{
		excerpt:
			"An opening post of middling length that wraps onto a second line on a phone.",
		tags: 1,
		title: "Short title",
	},
	{ excerpt: "", tags: 1, title: "A thread with no opening text at all" },
	{
		excerpt:
			"A usual opening post runs on for about this long before the card cuts it off, so it takes two lines on a wide screen.",
		tags: 0,
		title: "Another thread title of a usual length",
	},
	{
		excerpt: "A shorter opening post, one line.",
		tags: 1,
		title: "A thread title of middling length",
	},
];

function sampleCategory(index: number, name: string): Category {
	return {
		color: "",
		description: "",
		icon: "",
		id: sampleId(90 + index),
		legacyId: null,
		name,
		priority: index,
	};
}

/** Category names as long as the forum's own. */
export const SAMPLE_CATEGORIES: Category[] = [
	"general",
	"announcements",
	"suggestions",
	"guides",
	"bug reports",
	"off topic",
].map((name, index) => sampleCategory(index, name));

function sampleThread(index: number): ThreadListItem {
	const shape = SHAPES[index % SHAPES.length] ?? SHAPES[0];
	return {
		author: {
			avatar: "",
			badge: null,
			id: NO_ID,
			name: "Player name",
			nameColor: "",
			steamId: "",
		},
		comments: 12,
		createdAt: SOME_TIME,
		excerpt: shape?.excerpt ?? "",
		hasPoll: false,
		id: sampleId(index),
		lastActivityAt: SOME_TIME,
		legacyId: null,
		locked: false,
		pinned: false,
		reactions: 0,
		tags: SAMPLE_CATEGORIES.slice(0, shape?.tags ?? 0),
		title: shape?.title ?? "",
		views: 1200,
	};
}

/** A first page of the feed: as many rows as fill a screen. */
export const SAMPLE_THREADS: ThreadListItem[] = Array.from(
	{ length: 8 },
	(_, index) => sampleThread(index)
);

/** Two pinned threads, the usual pair above the feed. */
export const SAMPLE_PINNED: ThreadListItem[] = [
	{ ...sampleThread(20), pinned: true },
	{ ...sampleThread(21), pinned: true },
];
