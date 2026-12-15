// One write path for every importer: insert a row with a new slug, or update
// the row of the same source only when something in it changed. Rows are
// keyed by (source.kind, source.id), so re-runs never duplicate.
import type {
	UpdateMediaKind,
	UpdateRefKind,
	UpdateSourceKind,
	UpdateType,
} from "@hype/contracts/updates-limits";
import { UpdateEntryModel } from "@hype/db";

export interface EntryRow {
	author: string | null;
	body: { format: string; text: string } | null;
	cover: { alt: string; url: string } | null;
	date: Date;
	editedAt: Date | null;
	major: boolean;
	media: {
		kind: UpdateMediaKind;
		originalUrl: string;
		sha256: string;
		url: string;
	}[];
	ref: { id: string; kind: UpdateRefKind; path: string; title: string } | null;
	source: { id: string; kind: UpdateSourceKind; url: string };
	summary: string;
	title: string;
	type: UpdateType;
	videos: { canEmbed: boolean; url: string }[];
}

export type UpsertOutcome = "created" | "updated" | "unchanged";
export type UpsertCounts = Record<UpsertOutcome, number>;

/** A source item that has no row, and why. */
export interface NotImported {
	id: string;
	reason: string;
	title: string;
	url: string;
}

const FIELDS = [
	"author",
	"body",
	"cover",
	"date",
	"editedAt",
	"major",
	"media",
	"ref",
	"source",
	"summary",
	"title",
	"type",
	"videos",
] as const;

const DUPLICATE_KEY = 11_000;

/** Stable JSON of a value: dates as ISO, keys sorted, undefined as null. */
function stable(value: unknown): string {
	if (value instanceof Date) {
		return JSON.stringify(value.toISOString());
	}
	if (Array.isArray(value)) {
		return `[${value.map(stable).join(",")}]`;
	}
	if (value && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([key]) => key !== "_id")
			.sort(([a], [b]) => a.localeCompare(b));
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
	}
	return JSON.stringify(value ?? null);
}

const pick = (doc: Record<string, unknown>) =>
	Object.fromEntries(FIELDS.map((field) => [field, doc[field] ?? null]));

/** Insert or refresh the row of `row.source`. `slug` is asked only for a new row. */
export async function upsertEntry(
	row: EntryRow,
	slug: () => Promise<string>
): Promise<UpsertOutcome> {
	const key = { "source.id": row.source.id, "source.kind": row.source.kind };
	const existing = await UpdateEntryModel.findOne(key).lean();
	if (existing) {
		if (
			stable(pick(existing as Record<string, unknown>)) ===
			stable(pick(row as unknown as Record<string, unknown>))
		) {
			return "unchanged";
		}
		await UpdateEntryModel.updateOne(
			{ _id: existing._id },
			{ $set: { ...row } }
		);
		return "updated";
	}
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a retry follows a lost slug race
			await UpdateEntryModel.create({ ...row, slug: await slug() });
			return "created";
		} catch (error) {
			const { code } = error as { code?: number };
			// Another writer took the slug (or the row) between the check and the insert.
			if (code !== DUPLICATE_KEY || attempt >= 2) {
				throw error;
			}
			if (await UpdateEntryModel.exists(key)) {
				return "unchanged";
			}
		}
	}
}

/** Remove the rows of `kind` whose source item is gone. Returns how many. */
export async function removeMissing(
	kind: UpdateSourceKind,
	keep: readonly string[]
): Promise<number> {
	const { deletedCount } = await UpdateEntryModel.deleteMany({
		"source.id": { $nin: [...keep] },
		"source.kind": kind,
	});
	return deletedCount;
}
