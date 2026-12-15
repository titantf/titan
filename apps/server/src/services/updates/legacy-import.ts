// Legacy titan.tf content for the updates hub, from an export of the old
// site's PUBLIC content tables only: news (the in-game news feed), blog,
// patch (the changelogs), event and calendar (Townhall posts). The export is
// refused when it holds any other table, and only the columns below are
// read: no users, sessions, addresses, emails or orders ever pass through.
// Promotions are not imported: they are secret promo codes.
//
// A row whose record the legacy migration (packages/migrate) already brought
// into hype is skipped: the hype sync gives it its entry, pointing at the
// record. Everything else gets a `legacy` entry with its own body.
//
// Held: Security holds the legacy import until the Steam sign-in fix is live;
// it runs only with UPDATES_LEGACY_IMPORT on (scripts/updates.ts legacy).
import {
	UPDATE_BODY_FORMAT,
	type UpdateType,
} from "@hype/contracts/updates-limits";
import {
	BlogPostModel,
	CalendarPostModel,
	EventModel,
	PatchModel,
} from "@hype/db";
import { z } from "zod";
import { escapeMarkdown } from "./bbcode/markdown";
import { hypeMajor } from "./classify";
import { freeSlug } from "./slug";
import { markdownSummary } from "./summary";
import {
	type EntryRow,
	type NotImported,
	type UpsertCounts,
	upsertEntry,
} from "./upsert";

/** The old site's address (its pages redirect to the new ones). */
export const LEGACY_ORIGIN = "https://titan.tf";
export const LEGACY_PUBLIC_TABLES = [
	"news",
	"blog",
	"patch",
	"event",
	"calendar",
] as const;

const int = z.coerce.number().int();
const flag = z.coerce
	.number()
	.int()
	.transform((n) => n === 1);
const text = z
	.string()
	.nullish()
	.transform((s) => (typeof s === "string" ? s : ""));

const postRow = z.object({
	banner: text,
	content: text,
	date: int,
	id: int,
	title: text,
	visible: flag,
});
const tables = {
	blog: postRow,
	calendar: postRow,
	event: z.object({
		banner: text,
		deleted: flag,
		description: text,
		id: int,
		parent_id: int.default(0),
		pending: flag.default(false),
		start: int,
		/** '0' = hosted by the site; only those are site updates. */
		steamid: z.coerce.string(),
		title: text,
	}),
	news: z.object({
		date: int,
		description: text,
		id: int,
		link: text,
		message: text,
	}),
	patch: postRow.extend({ number: z.coerce.string() }),
};

export const legacyExportSchema = z
	.object({
		tables: z
			.object({
				blog: z.array(tables.blog).default([]),
				calendar: z.array(tables.calendar).default([]),
				event: z.array(tables.event).default([]),
				news: z.array(tables.news).default([]),
				patch: z.array(tables.patch).default([]),
			})
			// Any other table (users, sessions, orders...) fails the whole export.
			.strict(),
	})
	.strict();

const LEGACY_TEXT_RE = /\\(r\\n|n|r|'|"|\\)|\r\n/g;
const HTTP_RE = /^https?:\/\//i;

/**
 * The old PHP site stored slash-escaped text ("\\n", "\\'"); every line
 * break, escaped or real, becomes one LF (the rule packages/migrate applies).
 */
export const legacyText = (value: string): string =>
	value.replace(LEGACY_TEXT_RE, (_all, c: string | undefined) => {
		if (c === undefined || c === "r\\n" || c === "n") {
			return "\n";
		}
		return c === "r" ? "" : c;
	});

const unix = (seconds: number) => new Date(seconds * 1000);

interface Candidate {
	legacyId: number;
	model: "blog" | "calendar" | "event" | "patch" | null;
	row: EntryRow;
}

function entry(o: {
	body: string;
	date: number;
	id: string;
	major?: boolean;
	path: string;
	title: string;
	type: UpdateType;
	banner?: string;
}): EntryRow {
	const title = legacyText(o.title).trim();
	const body = o.body.trim();
	return {
		author: null,
		body: { format: UPDATE_BODY_FORMAT, text: body },
		cover: o.banner?.startsWith("https://")
			? { alt: title, url: o.banner }
			: null,
		date: unix(o.date),
		editedAt: null,
		major: o.major ?? hypeMajor(title),
		media: [],
		ref: null,
		source: { id: o.id, kind: "legacy", url: `${LEGACY_ORIGIN}${o.path}` },
		summary: markdownSummary(body, title),
		title,
		type: o.type,
		videos: [],
	};
}

function candidates(data: z.infer<typeof legacyExportSchema>): Candidate[] {
	const t = data.tables;
	return [
		...t.blog
			.filter((b) => b.visible)
			.map((b) => ({
				legacyId: b.id,
				model: "blog" as const,
				row: entry({
					banner: b.banner,
					body: legacyText(b.content),
					date: b.date,
					id: `blog-${b.id}`,
					path: `/blog/${b.id}`,
					title: b.title,
					type: "blog",
				}),
			})),
		...t.patch
			.filter((p) => p.visible)
			.map((p) => ({
				legacyId: p.id,
				model: "patch" as const,
				row: entry({
					banner: p.banner,
					body: legacyText(p.content),
					date: p.date,
					id: `patch-${p.id}`,
					path: `/patch/${encodeURIComponent(p.number)}`,
					title: p.title
						? `Patch ${p.number}: ${p.title}`
						: `Patch ${p.number}`,
					type: "patch",
				}),
			})),
		...t.event
			.filter(
				(e) =>
					e.steamid === "0" && !e.deleted && !e.pending && e.parent_id === 0
			)
			.map((e) => ({
				legacyId: e.id,
				model: "event" as const,
				row: entry({
					banner: e.banner,
					body: legacyText(e.description),
					date: e.start,
					id: `event-${e.id}`,
					path: `/events/${e.id}`,
					title: e.title,
					type: "event",
				}),
			})),
		...t.calendar
			.filter((c) => c.visible)
			.map((c) => ({
				legacyId: c.id,
				model: "calendar" as const,
				row: entry({
					banner: c.banner,
					body: legacyText(c.content),
					date: c.date,
					id: `calendar-${c.id}`,
					path: `/calendar/${c.id}`,
					title: c.title,
					type: "event",
				}),
			})),
		...t.news.map((n) => {
			const link = HTTP_RE.test(n.link)
				? `\n\n[${escapeMarkdown(n.link)}](<${n.link}>)`
				: "";
			return {
				legacyId: n.id,
				model: null,
				row: entry({
					body: `${escapeMarkdown(legacyText(n.description))}${link}`,
					date: n.date,
					id: `news-${n.id}`,
					path: "/",
					title: n.message,
					type: "announcement",
				}),
			};
		}),
	];
}

const MIGRATED = {
	blog: (legacyId: number) => BlogPostModel.exists({ legacyId }),
	calendar: (legacyId: number) => CalendarPostModel.exists({ legacyId }),
	event: (legacyId: number) => EventModel.exists({ legacyId }),
	patch: (legacyId: number) => PatchModel.exists({ legacyId }),
};

export interface LegacyImportResult extends UpsertCounts {
	/** Rows whose record is already in hype (the hype sync covers them). */
	inHype: number;
	notImported: NotImported[];
	read: number;
}

/** Import an export of the legacy public content tables. */
export async function importLegacyPublic(
	raw: unknown
): Promise<LegacyImportResult> {
	const data = legacyExportSchema.parse(raw);
	const list = candidates(data);
	const result: LegacyImportResult = {
		created: 0,
		inHype: 0,
		notImported: [],
		read: list.length,
		unchanged: 0,
		updated: 0,
	};
	for (const c of list) {
		// biome-ignore lint/performance/noAwaitInLoops: one row at a time keeps slugs stable
		if (c.model && (await MIGRATED[c.model](c.legacyId))) {
			result.inHype += 1;
			continue;
		}
		if (!(c.row.title && c.row.body?.text)) {
			result.notImported.push({
				id: c.row.source.id,
				reason: "no title or no text",
				title: c.row.title,
				url: c.row.source.url,
			});
			continue;
		}
		const outcome = await upsertEntry(c.row, () =>
			freeSlug(c.row.title, c.row.date)
		);
		result[outcome] += 1;
	}
	return result;
}
