// Update rows for hype's own records: blog posts, the site's own events
// (hosted by staff or by the system; players' community events are not site
// updates), the Advent calendars, the Secret Santa rounds and the Return of the
// Legends page. Rows only point at the records (`ref`); the entry page shows the
// record's own content, so nothing drifts. A sweep: rows of records that are
// gone, hidden or unpublished are removed. Runs when one of those
// collections changes (jobs/stream/triggers.ts) and on a backstop schedule.
// The old patch notes are not swept: they are moved here once (./move.ts).
import type { UpdateSourceKind } from "@hype/contracts/updates-limits";
import {
	AdventCalendarModel,
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	PatchModel,
	SecretSantaEventModel,
	UpdateEntryModel,
	UserModel,
} from "@hype/db";

import { dayStart, utcDayKey } from "../advent/rules";
import { bannersOf } from "../events/campaign-picture";
import { effectiveEnd } from "../events/schedule";
import { PUBLISHED } from "../social/content-common";
import { hypeMajor } from "./classify";
import { freeSlug } from "./slug";
import { markdownSummary, unslash } from "./summary";
import {
	type EntryRow,
	removeMissing,
	type UpsertCounts,
	upsertEntry,
} from "./upsert";

/** The Return of the Legends page (a fixed page, no record of its own). */
export const LEGENDS_PAGE = {
	id: "return-of-the-legends",
	path: "/return-of-the-legends",
	summary:
		"The 2026 major update of titan.tf: the old banners raised, a new Loadout, servers with your own ping, all 125 taunts and snow for the winter.",
	title: "Return of the Legends",
};
const LEGENDS_RE = /return of the legends|\/return-of-the-legends\b/i;
const SAFE_COVER_RE = /^(https:\/\/|\/(?!\/))\S+$/;

type Row = EntryRow;

/** Roles whose events are the site's own. */
const STAFF_ROLES = ["mod", "admin", "root"];

const cover = (banner: string | undefined, alt: string) =>
	banner && SAFE_COVER_RE.test(banner) ? { alt, url: banner } : null;

/** The pages of the season have no banner of their own (files of apps/web). */
const ADVENT_COVER = "/servers/menu/xmas2020-1280.webp";
const SANTA_COVER = "/landing/scenes/fireplace.webp";

const base = {
	author: null,
	body: null,
	editedAt: null,
	media: [],
	videos: [],
} satisfies Partial<EntryRow>;

async function blogRows(): Promise<Row[]> {
	const blogs = await BlogPostModel.find(PUBLISHED)
		.select("title content banner publishedAt updatedAt")
		.lean();
	return blogs.map((b) => {
		const id = String(b._id);
		const title = b.title?.trim() || "Blog post";
		const path = `/blog/${id}`;
		return {
			...base,
			cover: cover(b.banner, title),
			date: b.publishedAt,
			major: hypeMajor(title),
			ref: { id, kind: "blog", path, title },
			source: { id, kind: "hype-blog", url: path },
			summary: markdownSummary(b.content, title),
			title,
			type: "blog",
		};
	});
}

/**
 * Events join the timeline when they are over (the backstop sweep adds them):
 * only the event history lists them, and one that still runs is on /events.
 * One that is there stays when its host leaves the staff.
 */
async function eventRows(now: Date): Promise<Row[]> {
	const [events, staff, listed] = await Promise.all([
		EventModel.find({
			deleted: { $in: [false, null] },
			parentId: null,
			pending: { $in: [false, null] },
			startAt: { $lte: now },
		})
			.select("title description banner startAt endAt hostId")
			.lean(),
		UserModel.find({ role: { $in: STAFF_ROLES } })
			.select("_id")
			.lean(),
		UpdateEntryModel.find({ "source.kind": "hype-events" })
			.select("source.id")
			.lean(),
	]);
	const staffIds = new Set(staff.map((u) => String(u._id)));
	const listedIds = new Set(listed.map((row) => row.source.id));
	const own = events.filter(
		(e) =>
			effectiveEnd(e) <= now &&
			(!e.hostId ||
				staffIds.has(String(e.hostId)) ||
				listedIds.has(String(e._id)))
	);
	const bannerOf = await bannersOf(own);
	return own.map((e) => {
		const id = String(e._id);
		const title = unslash(e.title).trim();
		const path = `/events/${id}`;
		return {
			...base,
			cover: cover(bannerOf(e), title),
			date: e.startAt,
			major: hypeMajor(title),
			ref: { id, kind: "event", path, title },
			source: { id, kind: "hype-events", url: path },
			summary: markdownSummary(unslash(e.description ?? ""), title),
			title,
			type: "event",
		};
	});
}

const dayLabel = (date: Date) =>
	date.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
	});

/** "1 to 25 December", or "20 November to 14 December" across two months. */
function dayRange(first: string, last: string): string {
	const from = dayLabel(dayStart(first));
	const to = dayLabel(dayStart(last));
	const sameMonth = first.slice(0, 7) === last.slice(0, 7);
	return `${sameMonth ? from.split(" ")[0] : from} to ${to}`;
}

/**
 * What an Advent row says. The days are the doors' own: a calendar can go live
 * after its first door. Once the last door's UTC day is over no door can be
 * opened, so the text stops asking for it.
 */
function adventSummary(doors: readonly { date: string }[], now: Date): string {
	const dates = doors.map((d) => d.date).sort();
	const [first] = dates;
	const last = dates.at(-1);
	if (!(first && last)) {
		return "A calendar with a reward behind each door.";
	}
	const days = dayRange(first, last);
	return utcDayKey(now) > last
		? `${doors.length} doors with a reward each, one a day from ${days}.`
		: `${doors.length} doors, one a day from ${days}: open each for a reward.`;
}

/** Townhall calendar posts (legacy `calendar`, the /calendar page). */
async function calendarRows(): Promise<Row[]> {
	const posts = await CalendarPostModel.find({ visible: true })
		.select("title content banner publishedAt")
		.lean();
	return posts.map((c) => {
		const id = String(c._id);
		const title = c.title.trim();
		const path = `/calendar/${id}`;
		return {
			...base,
			cover: cover(c.banner, title),
			date: c.publishedAt,
			major: hypeMajor(title),
			ref: { id, kind: "calendar", path, title },
			source: { id: `calendar-${id}`, kind: "hype-events", url: path },
			summary: markdownSummary(c.content, title),
			title,
			type: "event",
		};
	});
}

async function seasonalRows(now: Date): Promise<Row[]> {
	const [calendars, rounds] = await Promise.all([
		AdventCalendarModel.find({ liveAt: { $lte: now } })
			.select("year liveAt doors")
			.lean(),
		SecretSantaEventModel.find({
			signupOpensAt: { $lte: now },
			status: { $ne: "cancelled" },
		})
			.select("year signupOpensAt opensAt")
			.lean(),
	]);
	const advent: Row[] = calendars.map((c) => {
		const title = `Advent Calendar ${c.year}`;
		return {
			...base,
			cover: cover(ADVENT_COVER, title),
			date: c.liveAt,
			major: true,
			ref: { id: String(c._id), kind: "advent", path: "/advent", title },
			source: { id: `advent-${c.year}`, kind: "hype-pages", url: "/advent" },
			summary: adventSummary(c.doors, now),
			title,
			type: "event",
		};
	});
	const santa: Row[] = rounds.map((r) => {
		const title = `Secret Santa ${r.year}`;
		return {
			...base,
			cover: cover(SANTA_COVER, title),
			date: r.signupOpensAt,
			major: true,
			ref: {
				id: String(r._id),
				kind: "secret-santa",
				path: "/secret-santa",
				title,
			},
			source: {
				id: `secret-santa-${r.year}`,
				kind: "hype-pages",
				url: "/secret-santa",
			},
			summary: `The gift exchange of ${r.year}: joining opened ${dayLabel(r.signupOpensAt)}, ${r.opensAt <= now ? "gifts opened" : "gifts open"} ${dayLabel(r.opensAt)}.`,
			title,
			type: "event",
		};
	});
	return [...advent, ...santa];
}

/**
 * Return of the Legends: the page has no record or date of its own, so its
 * row is dated by the first published blog post or patch note that names or
 * links it. No such post yet: no row.
 */
async function legendsRow(): Promise<Row | null> {
	const filter = {
		$or: [{ title: LEGENDS_RE }, { content: LEGENDS_RE }],
		...PUBLISHED,
	};
	const [blog, patch] = await Promise.all([
		BlogPostModel.findOne(filter)
			.sort("publishedAt")
			.select("publishedAt")
			.lean(),
		PatchModel.findOne(filter).sort("publishedAt").select("publishedAt").lean(),
	]);
	const dates = [blog?.publishedAt, patch?.publishedAt].filter(
		(d): d is Date => d instanceof Date
	);
	if (dates.length === 0) {
		return null;
	}
	const date = new Date(Math.min(...dates.map((d) => d.getTime())));
	return {
		...base,
		cover: null,
		date,
		major: true,
		ref: {
			id: LEGENDS_PAGE.id,
			kind: "page",
			path: LEGENDS_PAGE.path,
			title: LEGENDS_PAGE.title,
		},
		source: { id: LEGENDS_PAGE.id, kind: "hype-pages", url: LEGENDS_PAGE.path },
		summary: LEGENDS_PAGE.summary,
		title: LEGENDS_PAGE.title,
		type: "update",
	};
}

export interface HypeSyncResult extends UpsertCounts {
	removed: number;
}

/** Create, refresh and remove the rows of hype's own records. */
export async function syncHypeRecords(
	now = new Date()
): Promise<HypeSyncResult> {
	const [blogs, events, calendar, seasonal, legends] = await Promise.all([
		blogRows(),
		eventRows(now),
		calendarRows(),
		seasonalRows(now),
		legendsRow(),
	]);
	const pages = legends ? [...seasonal, legends] : seasonal;
	const groups: [UpdateSourceKind, Row[]][] = [
		["hype-blog", blogs],
		["hype-events", [...events, ...calendar]],
		["hype-pages", pages],
	];
	const result: HypeSyncResult = {
		created: 0,
		removed: 0,
		unchanged: 0,
		updated: 0,
	};
	for (const [kind, rows] of groups) {
		for (const row of rows) {
			// biome-ignore lint/performance/noAwaitInLoops: small sweeps, one write at a time
			const outcome = await upsertEntry(row, () =>
				freeSlug(row.title, row.date)
			);
			result[outcome] += 1;
		}
		result.removed += await removeMissing(
			kind,
			rows.map((r) => r.source.id)
		);
	}
	return result;
}
