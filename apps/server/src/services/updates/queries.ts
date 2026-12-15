// Read side of the updates hub: the timeline page (filters, search), the
// facets, one entry with its neighbours and the referenced record's content,
// the RSS items and the sitemap list.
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
	PatchModel,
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
import { storedVideos } from "./videos";

type Lean = Awaited<ReturnType<typeof leanEntry>>;
const leanEntry = (slug: string) => UpdateEntryModel.findOne({ slug }).lean();
type LeanRow = NonNullable<Lean>;

const CARD_FIELDS =
	"slug type title summary date source.kind cover major ref.kind ref.path";

/**
 * Records whose own page is the one reading page (12 Dec 2026): their card
 * opens that page, and /updates/<slug> of the record sends you there.
 */
const OWN_PAGE_REFS = new Set(["blog", "patch"]);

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
 * Every public read of the hub: an entry needs a real date. A missing or 0
 * date ("1 Jan 1970") is an unset record, never a public one.
 */
const DATED = { date: { $gt: new Date(0) } };

/** The filter of a hub query (search excluded). */
function filterOf(query: Pick<UpdatesQuery, "type" | "year">) {
	const filter: Record<string, unknown> = { ...DATED };
	if (query.type) {
		filter.type = query.type;
	}
	if (query.year) {
		filter.date = {
			...DATED.date,
			$gte: new Date(Date.UTC(query.year, 0, 1)),
			$lt: new Date(Date.UTC(query.year + 1, 0, 1)),
		};
	}
	return filter;
}

/** One page of the timeline, newest first; a search sorts by relevance. */
export async function listUpdates(query: UpdatesQuery) {
	const filter = filterOf(query);
	const page = { limit: UPDATES_PAGE_SIZE, page: query.page };
	const skip = (query.page - 1) * UPDATES_PAGE_SIZE;
	const term = query.q?.trim();
	if (!term) {
		const [rows, total] = await Promise.all([
			UpdateEntryModel.find(filter)
				.sort({ date: -1, _id: -1 })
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

/** Types and years that have entries, with their counts. */
export async function updateFacets(): Promise<UpdatesFacets> {
	const [types, years, typeYears] = await Promise.all([
		UpdateEntryModel.aggregate<{ _id: UpdateType; count: number }>([
			{ $match: DATED },
			{ $group: { _id: "$type", count: { $sum: 1 } } },
		]),
		UpdateEntryModel.aggregate<{ _id: number; count: number }>([
			{ $match: DATED },
			{ $group: { _id: { $year: "$date" }, count: { $sum: 1 } } },
		]),
		UpdateEntryModel.aggregate<{
			_id: { type: UpdateType; year: number };
			count: number;
		}>([
			{ $match: DATED },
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

/** The older and the newer entry on the timeline (ties broken by id). */
async function neighbours(row: LeanRow) {
	const fields = "slug title date type ref.kind ref.path";
	const [prev, next] = await Promise.all([
		UpdateEntryModel.findOne({
			...DATED,
			$or: [
				{ date: { $lt: row.date } },
				{ _id: { $lt: row._id }, date: row.date },
			],
		})
			.sort({ date: -1, _id: -1 })
			.select(fields)
			.lean(),
		UpdateEntryModel.findOne({
			...DATED,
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
const RECORD_PAGES = new Set(["blog", "patch", "event", "calendar"]);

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
		case "patch": {
			const patch = await PatchModel.findOne({ _id: ref.id, visible: true })
				.select("content")
				.lean();
			return patch ? renderContentMarkdown(patch.content ?? "") : undefined;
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

/** One entry, or null. */
export async function getUpdate(slug: string): Promise<UpdateEntry | null> {
	const row = await leanEntry(slug);
	if (!row || (row.date?.getTime() ?? 0) <= 0) {
		return null;
	}
	const ref = row.ref ?? null;
	const refHtml = ref ? await refContent(ref) : null;
	if (refHtml === undefined) {
		return null;
	}
	const around = await neighbours(row);
	const canonical =
		ref && RECORD_PAGES.has(ref.kind) ? ref.path : updatePath(row.slug);
	return {
		...toCard(row),
		...around,
		author: row.author ?? null,
		body: row.body?.text
			? { format: "rich-text", html: renderRichTextSync(row.body.text) }
			: null,
		canonicalUrl: absoluteSiteUrl(canonical),
		editedAt: row.editedAt ? row.editedAt.toISOString() : null,
		media: row.media.map((m) => ({
			kind: m.kind as "emoticon" | "image",
			originalUrl: m.originalUrl,
			url: m.url,
		})),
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

/** The newest entries for the RSS feed. */
export async function rssEntries() {
	const rows = await UpdateEntryModel.find(DATED)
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

/** Every entry's slug and last change, for the sitemap. */
export async function sitemapEntries() {
	const rows = await UpdateEntryModel.find(DATED)
		.sort({ date: -1, _id: -1 })
		.select("slug updatedAt date ref.kind ref.path")
		.lean();
	return {
		items: rows.map((r) => ({
			href: entryHref(r),
			lastModified: (
				(r as { updatedAt?: Date }).updatedAt ?? r.date
			).toISOString(),
			slug: r.slug,
		})),
	};
}
