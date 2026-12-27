// Read side of the Updates page: the list (filters, search), the facets, one
// entry with its neighbours and the referenced record's content, the RSS items,
// the sitemap list and the way from an old patch note's number to its update.
import {
	UPDATES_PAGE_SIZE,
	UPDATES_RSS_LIMIT,
	type UpdateCard,
	type UpdateEntry,
	type UpdateNeighbour,
	type UpdatesFacets,
	type UpdatesQuery,
	type UpdateType,
	updatePath,
} from "@hype/contracts/updates";
import {
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	mongoose,
	UpdateEntryModel,
} from "@hype/db";
import { pageResult } from "@hype/db/lib/pagination";

import { absoluteSiteUrl } from "../../lib/site";
import { renderContentMarkdown, renderRichTextSync } from "../core/format";
import {
	phraseSearch,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "../core/text-search";
import { LISTED, NOT_OWN_PAGE, webLink } from "./places";
import { storedVideos } from "./videos";

type Lean = Awaited<ReturnType<typeof leanEntry>>;
const leanEntry = (slug: string) => UpdateEntryModel.findOne({ slug }).lean();
type LeanRow = NonNullable<Lean>;

const CARD_FIELDS =
	"slug type title summary date source.kind cover major ref.kind ref.path";

/**
 * Records whose own page is the one reading page (12 Dec 2026): their card
 * opens that page, and /updates/<slug> of the record sends you there. An old
 * patch note is read here (#1962).
 */
const OWN_PAGE_REFS = new Set(["blog"]);

/** The page an entry opens: the record's own page, else /updates/<slug>. */
export function entryHref(row: Pick<LeanRow, "ref" | "slug">): string {
	const { ref } = row;
	return ref?.path && OWN_PAGE_REFS.has(ref.kind)
		? ref.path
		: updatePath(row.slug);
}
const SITE_PATH_RE = /^\/(?!\/)/;

/** A site path as an absolute address; outside addresses stay as they are. */
const absolute = (url: string) =>
	SITE_PATH_RE.test(url) ? absoluteSiteUrl(url) : url;

export function toCard(
	row: Pick<
		LeanRow,
		| "_id"
		| "cover"
		| "date"
		| "major"
		| "ref"
		| "slug"
		| "source"
		| "summary"
		| "title"
		| "type"
	>
): UpdateCard {
	return {
		cover: row.cover?.url
			? { alt: row.cover.alt ?? "", url: row.cover.url }
			: null,
		date: row.date.toISOString(),
		href: entryHref(row),
		id: String(row._id),
		major: Boolean(row.major),
		slug: row.slug,
		source: { kind: row.source.kind as UpdateCard["source"]["kind"] },
		summary: row.summary,
		title: row.title,
		type: row.type as UpdateType,
	};
}

/**
 * Every public read of the hub: shown, with a real date that has come. A
 * missing or 0 date ("1 Jan 1970") is an unset record, never a public one.
 */
const publicRows = (now = new Date()) => ({
	date: { $gt: new Date(0), $lte: now },
	hidden: { $ne: true },
});

/** The public rows the site lists, blog posts and events included. */
const siteRows = (now = new Date()) => ({
	...publicRows(now),
	"shows.site": { $ne: false },
});

const isPublicRow = (row: Pick<LeanRow, "date" | "hidden">): boolean => {
	const time = row.date?.getTime() ?? 0;
	return !row.hidden && time > 0 && time <= Date.now();
};

/** The public rows the launcher lists (unset means yes). */
const launcherRows = (now = new Date()) => ({
	...publicRows(now),
	"shows.launcher": { $ne: false },
});

/**
 * The filter of a list query (search excluded). Blog posts and events have
 * their own pages: only a query for their type finds them.
 */
function filterOf(
	query: Partial<Pick<UpdatesQuery, "place" | "type" | "year">>
) {
	const shown = query.place === "launcher" ? launcherRows() : siteRows();
	const filter: Record<string, unknown> = query.type
		? { ...shown, type: query.type }
		: { ...shown, ...NOT_OWN_PAGE };
	if (query.year) {
		filter.date = {
			...shown.date,
			$gte: new Date(Date.UTC(query.year, 0, 1)),
			$lt: new Date(Date.UTC(query.year + 1, 0, 1)),
		};
	}
	return filter;
}

/** One page of the timeline by date; a search sorts by relevance. */
export async function listUpdates(
	query: Omit<UpdatesQuery, "place"> & Partial<Pick<UpdatesQuery, "place">>
) {
	const filter = filterOf(query);
	const page = { limit: UPDATES_PAGE_SIZE, page: query.page };
	const skip = (query.page - 1) * UPDATES_PAGE_SIZE;
	const term = query.q?.trim();
	if (!term) {
		const direction = query.sort === "oldest" ? 1 : -1;
		const [rows, total] = await Promise.all([
			UpdateEntryModel.find(filter)
				.sort({ date: direction, _id: direction })
				.skip(skip)
				.limit(UPDATES_PAGE_SIZE)
				.select(CARD_FIELDS)
				.lean(),
			UpdateEntryModel.countDocuments(filter),
		]);
		return pageResult(rows.map(toCard), total, page);
	}
	const searched = { ...filter, $text: phraseSearch(term) };
	return withSearchSlot(async () => {
		const [rows, total] = await Promise.all([
			UpdateEntryModel.find(searched, { score: { $meta: "textScore" } })
				.sort({ score: { $meta: "textScore" }, date: -1, _id: -1 })
				.skip(skip)
				.limit(UPDATES_PAGE_SIZE)
				.select(CARD_FIELDS)
				.maxTimeMS(SEARCH_MAX_TIME_MS)
				.lean(),
			UpdateEntryModel.countDocuments(searched).maxTimeMS(SEARCH_MAX_TIME_MS),
		]);
		return pageResult(rows.map(toCard), total, page);
	});
}

/** Types and years that have entries, with their counts (`UpdatesFacets`). */
export async function updateFacets(): Promise<UpdatesFacets> {
	const [types, years, typeYears] = await Promise.all([
		UpdateEntryModel.aggregate<{ _id: UpdateType; count: number }>([
			{ $match: siteRows() },
			{ $group: { _id: "$type", count: { $sum: 1 } } },
		]),
		UpdateEntryModel.aggregate<{ _id: number; count: number }>([
			{ $match: { ...siteRows(), ...LISTED } },
			{ $group: { _id: { $year: "$date" }, count: { $sum: 1 } } },
		]),
		UpdateEntryModel.aggregate<{
			_id: { type: UpdateType; year: number };
			count: number;
		}>([
			{ $match: siteRows() },
			{
				$group: {
					_id: { type: "$type", year: { $year: "$date" } },
					count: { $sum: 1 },
				},
			},
		]),
	]);
	return {
		types: types
			.map((t) => ({ count: t.count, type: t._id }))
			.sort((a, b) => a.type.localeCompare(b.type)),
		years: years
			.map((y) => ({ count: y.count, year: y._id }))
			.sort((a, b) => b.year - a.year),
		typeYears: typeYears
			.map((t) => ({ count: t.count, type: t._id.type, year: t._id.year }))
			.sort((a, b) => b.year - a.year || a.type.localeCompare(b.type)),
	};
}

const neighbour = (
	row: Pick<LeanRow, "date" | "ref" | "slug" | "title" | "type"> | null
): UpdateNeighbour | null =>
	row
		? {
				date: row.date.toISOString(),
				href: entryHref(row),
				slug: row.slug,
				title: row.title,
				type: row.type as UpdateType,
			}
		: null;

/** The older and the newer entry on the list (ties broken by id). */
async function neighbours(row: LeanRow) {
	const fields = "slug title date type ref.kind ref.path";
	const [prev, next] = await Promise.all([
		UpdateEntryModel.findOne({
			...siteRows(),
			...LISTED,
			$or: [
				{ date: { $lt: row.date } },
				{ _id: { $lt: row._id }, date: row.date },
			],
		})
			.sort({ date: -1, _id: -1 })
			.select(fields)
			.lean(),
		UpdateEntryModel.findOne({
			...siteRows(),
			...LISTED,
			$or: [
				{ date: { $gt: row.date } },
				{ _id: { $gt: row._id }, date: row.date },
			],
		})
			.sort({ date: 1, _id: 1 })
			.select(fields)
			.lean(),
	]);
	return { next: neighbour(next), prev: neighbour(prev) };
}

/** Pages whose one page shows this record (they are its canonical address). */
const RECORD_PAGES = new Set(["blog", "event", "calendar"]);

/** The address search engines keep of an entry: its record's page, else its own. */
const canonicalPath = ({ ref, slug }: Pick<LeanRow, "ref" | "slug">): string =>
	ref?.path && RECORD_PAGES.has(ref.kind) ? ref.path : updatePath(slug);

/**
 * The referenced record's own content, read live. `undefined` when the
 * record is gone or hidden (the entry is then not shown either).
 */
async function refContent(
	ref: NonNullable<LeanRow["ref"]>
): Promise<string | null | undefined> {
	if (RECORD_PAGES.has(ref.kind) && !mongoose.isValidObjectId(ref.id)) {
		return undefined;
	}
	switch (ref.kind) {
		case "blog": {
			const blog = await BlogPostModel.findOne({ _id: ref.id, visible: true })
				.select("content")
				.lean();
			return blog ? renderContentMarkdown(blog.content ?? "") : undefined;
		}
		case "event": {
			const event = await EventModel.findOne({
				_id: ref.id,
				deleted: { $in: [false, null] },
				pending: { $in: [false, null] },
			})
				.select("description")
				.lean();
			return event ? renderContentMarkdown(event.description ?? "") : undefined;
		}
		case "calendar": {
			const post = await CalendarPostModel.findOne({
				_id: ref.id,
				visible: true,
			})
				.select("content")
				.lean();
			return post ? renderContentMarkdown(post.content ?? "") : undefined;
		}
		default:
			// Advent, Secret Santa and fixed pages: the page itself is the content.
			return null;
	}
}

/** Rows with the text of another place; the others are written on this site. */
const IMPORTED = new Set(["legacy", "steam"]);

/** The row's own text as HTML. Text of this site can hold emotes and embeds. */
const bodyHtml = (kind: string, text: string): string =>
	IMPORTED.has(kind) ? renderRichTextSync(text) : renderContentMarkdown(text);

/** One entry, or null. */
export async function getUpdate(slug: string): Promise<UpdateEntry | null> {
	const row = await leanEntry(slug);
	if (!(row && isPublicRow(row))) {
		return null;
	}
	// An old patch note came here with its own text (./move.ts).
	const ref = row.ref && row.ref.kind !== "patch" ? row.ref : null;
	const refHtml = ref ? await refContent(ref) : null;
	if (refHtml === undefined) {
		return null;
	}
	const around = await neighbours(row);
	return {
		...toCard(row),
		...around,
		author: row.author ?? null,
		body: row.body?.text
			? {
					format: "rich-text",
					html: bodyHtml(row.source.kind, row.body.text),
				}
			: null,
		canonicalUrl: absoluteSiteUrl(canonicalPath(row)),
		editedAt: row.editedAt ? row.editedAt.toISOString() : null,
		link: webLink(row.link),
		media: row.media.map((m) => ({
			kind: m.kind as "emoticon" | "image",
			originalUrl: m.originalUrl,
			url: m.url,
		})),
		postId: row.feedPostId ? String(row.feedPostId) : null,
		ref: ref
			? {
					id: ref.id,
					kind: ref.kind as NonNullable<UpdateEntry["ref"]>["kind"],
					path: ref.path,
					title: ref.title,
				}
			: null,
		refHtml,
		source: {
			id: row.source.id,
			kind: row.source.kind as UpdateEntry["source"]["kind"],
			url: absolute(row.source.url),
		},
		videos: storedVideos(row.videos),
	};
}

const SHORT_PATCH = /^\d+$/;

/**
 * The page of an old patch note (`/patches/<number>`), or null. The short form
 * 97 is patch 2.1.97, unless a patch is numbered just that.
 */
export async function patchHref(patchNumber: string): Promise<string | null> {
	const numbers = SHORT_PATCH.test(patchNumber)
		? [patchNumber, `2.1.${patchNumber}`]
		: [patchNumber];
	const rows = await UpdateEntryModel.find({
		...publicRows(),
		patchNumber: { $in: numbers },
	})
		.select("patchNumber ref slug")
		.lean();
	const row = rows.find((r) => r.patchNumber === patchNumber) ?? rows[0];
	return row ? entryHref(row) : null;
}

/** The newest entries for the RSS feed, blog posts and events included. */
export async function rssEntries() {
	const rows = await UpdateEntryModel.find(siteRows())
		.sort({ date: -1, _id: -1 })
		.limit(UPDATES_RSS_LIMIT)
		.select("slug title summary date ref.kind ref.path")
		.lean();
	return rows.map((r) => ({
		description: r.summary,
		link: absoluteSiteUrl(entryHref(r)),
		pubDate: r.date,
		title: r.title,
	}));
}

/**
 * Every entry's slug and last change, for the sitemap. An entry about an event
 * or a calendar post is left out: its page names the record's own page as the
 * canonical one, and the sitemap has that page already.
 */
export async function sitemapEntries() {
	const rows = await UpdateEntryModel.find(siteRows())
		.sort({ date: -1, _id: -1 })
		.select("slug updatedAt date ref.kind ref.path")
		.lean();
	const own = rows.filter((r) => entryHref(r) === canonicalPath(r));
	return {
		items: own.map((r) => ({
			href: entryHref(r),
			lastModified: (
				(r as { updatedAt?: Date }).updatedAt ?? r.date
			).toISOString(),
			slug: r.slug,
		})),
	};
}
