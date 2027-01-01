// The self-service account export (/settings/data): every row of the
// player's the site holds in its database, as one JSON file. Legacy MySQL
// data is out of scope (CEO decision, 7 Dec 2026).
//
// POST /api/core/account/export makes a download link that works for
// EXPORT_LINK_MINUTES, or gives back the one that still works; GET /api/core/account/export/:id builds the file when
// it is downloaded, so the file is never stored (nor in any backup).
import {
	type AccountExport,
	type AccountExportLink,
	EXPORT_LINK_MINUTES,
	type exportCollectionSchema,
} from "@hype/contracts/account-data";
import { AccountExportModel, mongoose } from "@hype/db";
import type { z } from "zod";

import { exportFilter } from "./export-filter";
import { EXPORT_HIDDEN, withoutSurprise } from "./export-rules";
import {
	accountPlans,
	type CollectionPlan,
	EXPORT_SKIP,
	type Subject,
} from "./policy";
import { type RedactContext, redactDocument } from "./redact";

/** Rows per collection in one export. */
export const ROW_LIMIT = 5000;
/** Time one collection query may take. */
export const QUERY_MS = 10_000;
/** Collections read at once. */
const CONCURRENCY = 8;

export const EXPORT_NOTES = [
	"This file holds the rows the site keeps about you, by collection, as stored.",
	"Other players are shown as 'another player'. Passwords, session tokens, game seeds and other secrets are left out.",
	"What staff wrote for each other, such as notes on an appeal or a ticket, is left out too.",
	"A present that you have not unwrapped yet is in the file without what is inside.",
	"A collection with more rows than rowLimit is cut there and marked truncated. Ask staff for the rest through a support ticket.",
	"Collections under 'failed' could not be read in time. Try again later or ask staff through a support ticket.",
	"Data from the old site that was never moved to the new database is not in this file.",
];

export interface ExportAccount {
	createdAt: Date | null;
	name: string;
	role: string;
	steamId: string | null;
	userId: string;
}

type ExportCollection = z.infer<typeof exportCollectionSchema>;

type Row = Record<string, unknown> & { _id?: unknown };

/** Fields that the site shows from a moment on: the file has them from then on too. */
const SHOWN_FROM: Readonly<
	Record<string, { at: string; fields: readonly string[] }>
> = {
	pet_expeditions: { at: "returnsAt", fields: ["log", "rewards", "success"] },
};

/** The row without the fields that the site does not show yet. */
function shownNow(collection: string, row: Row, now: Date): Row {
	const later = SHOWN_FROM[collection];
	const from = later ? row[later.at] : null;
	return later && from instanceof Date && from > now
		? Object.fromEntries(
				Object.entries(row).filter(([field]) => !later.fields.includes(field))
			)
		: row;
}

const byText = (a: string, b: string): number => {
	if (a === b) {
		return 0;
	}
	return a < b ? -1 : 1;
};

async function readCollection(
	plan: CollectionPlan,
	subject: Subject,
	ctx: RedactContext
): Promise<ExportCollection | null> {
	const filter = exportFilter(plan, subject);
	if (!filter) {
		return null;
	}
	const hidden = [...plan.hidden, ...(EXPORT_HIDDEN[plan.collection] ?? [])];
	const projection = Object.fromEntries(hidden.map((p) => [p, 0]));
	// Not sorted by the database: to find the first of a very long history it
	// would read all of it, or walk the whole collection by _id (#4579).
	const docs = (await plan.model.collection
		.find(filter, { maxTimeMS: QUERY_MS, projection })
		.limit(ROW_LIMIT + 1)
		.toArray()) as Row[];
	if (docs.length === 0) {
		return null;
	}
	const truncated = docs.length > ROW_LIMIT;
	const now = new Date();
	const rows = docs
		.slice(0, ROW_LIMIT)
		.sort((a, b) => byText(String(a._id), String(b._id)))
		.map((doc) => {
			const shown = shownNow(plan.collection, doc, now);
			return redactDocument(
				withoutSurprise(plan.collection, shown, ctx.userId),
				ctx
			);
		});
	return { count: rows.length, rows, truncated };
}

/** Run `task` over `items`, `limit` at a time. */
async function eachLimited<T>(
	items: T[],
	limit: number,
	task: (item: T) => Promise<void>
): Promise<void> {
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const item = items[next];
			next += 1;
			if (item !== undefined) {
				// biome-ignore lint/performance/noAwaitInLoops: each worker takes one collection at a time
				await task(item);
			}
		}
	};
	await Promise.all(Array.from({ length: limit }, worker));
}

/** Build the export of one account. */
export async function buildAccountExport(
	account: ExportAccount,
	plans: CollectionPlan[] = accountPlans()
): Promise<AccountExport> {
	const subject: Subject = {
		steamId: account.steamId,
		userId: new mongoose.Types.ObjectId(account.userId),
	};
	const wanted = plans.filter((plan) => !EXPORT_SKIP.has(plan.collection));
	const ctx: RedactContext = {
		steamId: account.steamId,
		userId: account.userId,
		userRefs: new Set(wanted.flatMap((plan) => plan.userRefs)),
	};
	const collections: Record<string, ExportCollection> = {};
	const failed: string[] = [];
	await eachLimited(wanted, CONCURRENCY, async (plan) => {
		try {
			const result = await readCollection(plan, subject, ctx);
			if (result) {
				collections[plan.collection] = result;
			}
		} catch {
			failed.push(plan.collection);
		}
	});
	const sorted = Object.fromEntries(
		Object.entries(collections).sort(([a], [b]) => a.localeCompare(b))
	);
	return {
		account: {
			createdAt: account.createdAt?.toISOString() ?? null,
			id: account.userId,
			name: account.name,
			role: account.role,
			steamId: account.steamId,
		},
		collections: sorted,
		exportedAt: new Date().toISOString(),
		failed: failed.sort(),
		format: 1,
		notes: EXPORT_NOTES,
		rowLimit: ROW_LIMIT,
	};
}

/** File name of the download, by UTC day. */
export const exportFileName = (now = new Date()) =>
	`titan-tf-data-${now.toISOString().slice(0, 10)}.json`;

/** Same-site path of an export download. */
export const exportUrl = (id: string) => `/api/core/account/export/${id}`;

/** A link with less time left than this is not given out again. */
const LINK_REUSE_MS = 30_000;

/**
 * The player's newest download link that still works, or null: asking again
 * after a lost answer or a failed download gives it back (#1721).
 */
export async function openExportLink(
	userId: string,
	now = new Date()
): Promise<AccountExportLink | null> {
	const row = await AccountExportModel.findOne({
		expiresAt: { $gt: new Date(now.getTime() + LINK_REUSE_MS) },
		userId: new mongoose.Types.ObjectId(userId),
	})
		.sort({ expiresAt: -1 })
		.lean<{ _id: mongoose.Types.ObjectId; expiresAt: Date }>();
	if (!row) {
		return null;
	}
	const id = String(row._id);
	return { expiresAt: row.expiresAt.toISOString(), id, url: exportUrl(id) };
}

/** A new download link for the player's export. */
export async function createExportLink(
	userId: string,
	now = new Date()
): Promise<AccountExportLink> {
	const expiresAt = new Date(now.getTime() + EXPORT_LINK_MINUTES * 60_000);
	const row = await AccountExportModel.create({
		createdAt: now,
		expiresAt,
		userId: new mongoose.Types.ObjectId(userId),
	});
	const id = String(row._id);
	return { expiresAt: expiresAt.toISOString(), id, url: exportUrl(id) };
}

/**
 * Use a download link: true when `id` is the player's own link and has not
 * expired (the TTL index removes rows up to a minute late, so the time is
 * checked here too). Counts the download.
 */
export async function useExportLink(
	id: string,
	userId: string,
	now = new Date()
): Promise<boolean> {
	const row = await AccountExportModel.findOneAndUpdate(
		{
			_id: new mongoose.Types.ObjectId(id),
			expiresAt: { $gt: now },
			userId: new mongoose.Types.ObjectId(userId),
		},
		{ $inc: { downloads: 1 } }
	).lean();
	return row !== null;
}
