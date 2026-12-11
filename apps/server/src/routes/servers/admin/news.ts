// In-game news (news.php + external/admin/news.php): the staff list with its
// state (live, scheduled, ended) and the create / edit / end / delete actions.
// Mods and up; every change leaves a specific row in the staff log.

import type {
	StaffNewsCounts,
	StaffNewsList,
	StaffNewsRow,
	StaffNewsSort,
	StaffNewsState,
	StaffNewsStatus,
} from "@hype/contracts/staff-events-news";
import {
	STAFF_NEWS_DEFAULT_SORT,
	STAFF_NEWS_SORTS,
} from "@hype/contracts/staff-events-news";
import { ProfileModel, ServerNewsModel } from "@hype/db";
import {
	pageQuerySchema,
	pageResult,
	parsePage,
} from "@hype/db/lib/pagination";
import { escapeRegex } from "@hype/db/lib/text";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../../lib/http";
import {
	currentUser,
	HttpError,
	notFound,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { idParam, newsSchema } from "./shared";

interface NewsDoc {
	_id: unknown;
	body?: string | null;
	createdAt?: Date | null;
	createdBy?: unknown;
	endsAt: Date;
	link?: string | null;
	startsAt: Date;
	title: string;
}

const STATUSES = ["live", "scheduled", "ended", "all"] as const;

/** The same rule the game reads the feed with: `startsAt <= now < endsAt`. */
function stateOf(
	doc: Pick<NewsDoc, "endsAt" | "startsAt">,
	now: Date
): StaffNewsState {
	if (doc.endsAt.getTime() <= now.getTime()) {
		return "ended";
	}
	return doc.startsAt.getTime() > now.getTime() ? "scheduled" : "live";
}

const stateFilters = (
	now: Date
): Record<StaffNewsStatus, Record<string, unknown>> => ({
	all: {},
	ended: { endsAt: { $lte: now } },
	live: { endsAt: { $gt: now }, startsAt: { $lte: now } },
	scheduled: { endsAt: { $gt: now }, startsAt: { $gt: now } },
});

/**
 * The orders, as ordered pairs. Indexes: `{ endsAt, startsAt }` for `ending`,
 * `{ startsAt, _id }` for the other two (packages/db/src/models/server-news.ts).
 */
const SORT: Record<StaffNewsSort, [string, 1 | -1][]> = {
	ending: [
		["endsAt", 1],
		["_id", 1],
	],
	newest: [
		["startsAt", -1],
		["_id", -1],
	],
	starting: [
		["startsAt", 1],
		["_id", 1],
	],
};

/** Title or message contains `q` (literal, case-insensitive). */
const searchFilter = (q: string | undefined): Record<string, unknown> => {
	if (!q) {
		return {};
	}
	const text = { $options: "i", $regex: escapeRegex(q) };
	return { $or: [{ title: text }, { body: text }] };
};

async function creatorNames(docs: NewsDoc[]): Promise<Map<string, string>> {
	const ids = [
		...new Set(docs.filter((d) => d.createdBy).map((d) => String(d.createdBy))),
	];
	if (ids.length === 0) {
		return new Map();
	}
	const profiles = await ProfileModel.find({ userId: { $in: ids } })
		.select("userId name")
		.lean<{ name?: string; userId: unknown }[]>();
	return new Map(profiles.map((p) => [String(p.userId), p.name ?? ""]));
}

function toRow(
	doc: NewsDoc,
	names: Map<string, string>,
	now: Date
): StaffNewsRow {
	const creator = doc.createdBy ? String(doc.createdBy) : null;
	return {
		body: doc.body ?? "",
		createdAt: doc.createdAt ? doc.createdAt.toISOString() : null,
		createdBy: creator
			? { id: creator, name: names.get(creator) || "Staff" }
			: null,
		endsAt: doc.endsAt.toISOString(),
		id: String(doc._id),
		link: doc.link ?? "",
		startsAt: doc.startsAt.toISOString(),
		state: stateOf(doc, now),
		title: doc.title,
	};
}

async function rowOf(doc: NewsDoc, now = new Date()): Promise<StaffNewsRow> {
	return toRow(doc, await creatorNames([doc]), now);
}

const label = (doc: Pick<NewsDoc, "_id" | "title">) =>
	`in-game news "${doc.title}" (${String(doc._id)})`;
const runs = (doc: Pick<NewsDoc, "endsAt" | "startsAt">) =>
	`${doc.startsAt.toISOString()} to ${doc.endsAt.toISOString()}`;

/** What an edit changed, for the staff log: `title: "A" -> "B"; runs: … -> …`. */
function changes(before: NewsDoc, after: NewsDoc): string {
	const out: string[] = [];
	if (before.title !== after.title) {
		out.push(`title: "${before.title}" -> "${after.title}"`);
	}
	if ((before.body ?? "") !== (after.body ?? "")) {
		out.push("message changed");
	}
	if ((before.link ?? "") !== (after.link ?? "")) {
		out.push(`link: ${before.link || "none"} -> ${after.link || "none"}`);
	}
	if (runs(before) !== runs(after)) {
		out.push(`runs: ${runs(before)} -> ${runs(after)}`);
	}
	return out.length > 0 ? out.join("; ") : "nothing changed";
}

const count = z.number().int();
const rowSchema = z.object({
	body: z.string(),
	createdAt: z.string().nullable(),
	createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	endsAt: z.string(),
	id: z.string(),
	link: z.string(),
	startsAt: z.string(),
	state: z.enum(["live", "scheduled", "ended"]),
	title: z.string(),
});
const listResponse = z.object({
	counts: z.object({
		all: count,
		ended: count,
		live: count,
		scheduled: count,
	}),
	items: z.array(rowSchema),
	limit: count,
	page: count,
	pages: count,
	sort: z.enum(STAFF_NEWS_SORTS),
	total: count,
});

const listQuery = pageQuerySchema.extend({
	/** Title or message search (literal, case-insensitive). */
	q: z.string().trim().max(120).optional(),
	/** Left out: ending for live, starting for scheduled, newest otherwise. */
	sort: z.enum(STAFF_NEWS_SORTS).optional(),
	status: z.enum(STATUSES).default("all"),
});

export const newsRoutes = new Hono<AppEnv>()
	/**
	 * GET /news?status=live|scheduled|ended|all&q=&sort=ending|starting|newest&page=&limit=
	 * → rows + counts per state.
	 */
	.get(
		"/news",
		describe({
			description:
				"State is computed against the server clock: live = startsAt <= now < endsAt (what the game shows), scheduled = not started, ended = endsAt passed. `q` searches the title and the message; `counts` follow it. `sort` left out: what ends first for live, what starts first for scheduled, the newest start first otherwise; the order used is returned as `sort`.",
			response: listResponse,
			summary: "In-game news for staff, with counts per state",
		}),
		requireRole("mod"),
		validate("query", listQuery),
		async (c) => {
			const { q, sort, status, ...paging } = c.req.valid("query");
			const page = parsePage(paging);
			const now = new Date();
			const filters = stateFilters(now);
			const search = searchFilter(q);
			const order = sort ?? STAFF_NEWS_DEFAULT_SORT[status];
			const countOf = (which: StaffNewsStatus) =>
				ServerNewsModel.countDocuments({ ...search, ...filters[which] });
			const [docs, all, ended, live, scheduled] = await Promise.all([
				ServerNewsModel.find({ ...search, ...filters[status] })
					.sort(SORT[order])
					.skip(page.skip)
					.limit(page.limit)
					.lean<NewsDoc[]>(),
				countOf("all"),
				countOf("ended"),
				countOf("live"),
				countOf("scheduled"),
			]);
			const counts: StaffNewsCounts = { all, ended, live, scheduled };
			const names = await creatorNames(docs);
			const list: StaffNewsList = {
				...pageResult(
					docs.map((d) => toRow(d, names, now)),
					counts[status],
					page
				),
				counts,
				sort: order,
			};
			return c.json(list);
		}
	)
	/** POST /news { title, body, link, startsAt, endsAt } → 201 row. */
	.post(
		"/news",
		describe({
			response: rowSchema,
			status: 201,
			summary: "Create in-game news",
		}),
		requireRole("mod"),
		idempotent(),
		validate("json", newsSchema),
		async (c) => {
			const created = await ServerNewsModel.create({
				...c.req.valid("json"),
				createdBy: currentUser(c).id,
			});
			const doc = created.toObject() as unknown as NewsDoc;
			await logStaffAction(
				staffActorOf(c),
				`created ${label(doc)} (runs ${runs(doc)})`
			);
			return c.json(await rowOf(doc), 201);
		}
	)
	/** PATCH /news/:id (full body) → row. */
	.patch(
		"/news/:id",
		describe({ response: rowSchema, summary: "Edit in-game news" }),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", newsSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const before = await ServerNewsModel.findById(id).lean<NewsDoc>();
			const doc = before
				? await ServerNewsModel.findByIdAndUpdate(
						id,
						{ $set: c.req.valid("json") },
						{ returnDocument: "after", runValidators: true }
					).lean<NewsDoc>()
				: null;
			if (!(before && doc)) {
				throw notFound("News not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`edited ${label(before)} (${changes(before, doc)})`
			);
			return c.json(await rowOf(doc));
		}
	)
	/** POST /news/:id/end → row; takes live news out of the game now. */
	.post(
		"/news/:id/end",
		describe({
			errors: [
				{
					code: "NEWS_NOT_LIVE",
					description: "Only news that is live can be ended",
					status: 409,
				},
			],
			response: rowSchema,
			summary: "End live in-game news now (sets endsAt to the server time)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const { id } = c.req.valid("param");
			const now = new Date();
			const before = await ServerNewsModel.findById(id).lean<NewsDoc>();
			if (!before) {
				throw notFound("News not found");
			}
			// Guarded on the live window, so two staff ending it at once agree.
			const doc = await ServerNewsModel.findOneAndUpdate(
				{ _id: id, endsAt: { $gt: now }, startsAt: { $lte: now } },
				{ $set: { endsAt: now } },
				{ returnDocument: "after" }
			).lean<NewsDoc>();
			if (!doc) {
				throw new HttpError(
					409,
					"NEWS_NOT_LIVE",
					"This news is not live, so there is nothing to end"
				);
			}
			await logStaffAction(
				staffActorOf(c),
				`ended ${label(doc)} (until ${before.endsAt.toISOString()} -> ${now.toISOString()})`
			);
			return c.json(await rowOf(doc, now));
		}
	)
	/** DELETE /news/:id → { ok }. */
	.delete(
		"/news/:id",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "Delete in-game news",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const doc = await ServerNewsModel.findOneAndDelete({
				_id: c.req.valid("param").id,
			}).lean<NewsDoc>();
			if (!doc) {
				throw notFound("News not found");
			}
			await logStaffAction(
				staffActorOf(c),
				`deleted ${label(doc)} (${stateOf(doc, new Date())}, ran ${runs(doc)})`
			);
			return c.json({ ok: true as const });
		}
	);
