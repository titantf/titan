// The old site's unreleased features and items (legacy table `unreleased`,
// 35 rows; unreleased.titan.tf) into `UnreleasedEntry`. The migration
// (packages/migrate) archives the table whole in `legacy_unreleased`
// (columns camelCased, `id` as `legacyId`); this step reads that archive, so
// it needs no MySQL and no export file.
//
// Idempotent: the legacy id is the key. A re-run updates a row whose legacy
// text changed and leaves the rest alone; the slug is set once, on insert.
// With `dryRun` it reads and counts, writing nothing. Every imported row has
// a numeric `legacyId` (hype's own rows have none), so `undoLegacyUnreleased`
// deletes exactly the imported rows.
//
// Never public: no route, page, search provider or listing reads
// `UnreleasedEntry` (pinned by ./legacy-unreleased-hidden.test.ts).
//
//   cd apps/server && bun src/scripts/legacy-imports.ts unreleased --target <url> [--write]
import { UPDATE_BODY_FORMAT } from "@hype/contracts/updates-limits";
import { mongoose, UnreleasedEntryModel } from "@hype/db";
import { z } from "zod";

import { legacyText } from "./legacy-import";

/** Rows this import created (hype's own rows have no `legacyId`). */
export const IMPORTED_UNRELEASED_FILTER = {
	legacyId: { $type: "number" },
} as const;

/** Archive collection of the legacy `unreleased` table (packages/migrate). */
export const LEGACY_UNRELEASED = "legacy_unreleased";

/** Longest slug; the rest of a long name is cut at a word. */
const SLUG_MAX = 64;
const MARKS_RE = /[̀-ͯ]/g;
const NON_WORD_RE = /[^a-z0-9]+/g;
const EDGE_HYPHEN_RE = /^-+|-+$/g;

// a NULL column may be missing from the archive row: "" (or not released)
const text = z
	.unknown()
	.optional()
	.transform((v) =>
		typeof v === "string" || typeof v === "number" ? legacyText(String(v)) : ""
	);
const archiveRow = z.object({
	alias: text,
	content: text,
	end: text,
	legacyId: z.coerce.number().int().positive(),
	name: text,
	released: z
		.unknown()
		.optional()
		.transform((v) => v === true || Number(v) === 1),
	start: text,
});

export interface UnreleasedImportReport {
	/** new rows (written, or that a real run would write) */
	created: number;
	dryRun: boolean;
	/** archive rows read */
	read: number;
	/** of the imported rows, those legacy marked as released after all */
	released: number;
	skipped: {
		/** no usable legacy id */
		invalid: number;
		/** empty name */
		noName: number;
	};
	/** rows already imported with the same text */
	unchanged: number;
	/** rows already imported whose legacy text changed */
	updated: number;
}

interface Fields {
	body: { format: string; text: string };
	endLabel: string;
	name: string;
	released: boolean;
	startLabel: string;
}

/** Lower-case ASCII words of a name, at most SLUG_MAX long. */
export function unreleasedSlug(name: string): string {
	const words = name
		.normalize("NFKD")
		.replace(MARKS_RE, "")
		.toLowerCase()
		.replaceAll("&", " and ")
		.replace(NON_WORD_RE, "-")
		.replace(EDGE_HYPHEN_RE, "");
	if (words.length <= SLUG_MAX) {
		return words;
	}
	const head = words.slice(0, SLUG_MAX);
	const cut = head.lastIndexOf("-");
	return (cut > SLUG_MAX / 2 ? head.slice(0, cut) : head).replace(
		EDGE_HYPHEN_RE,
		""
	);
}

/** The slug of a new row: its own, else with "-<legacy id>" when taken. */
function freeSlug(base: string, legacyId: number, taken: Set<string>): string {
	const own = base || `unreleased-${legacyId}`;
	return taken.has(own) ? `${own}-${legacyId}` : own;
}

const same = (a: Fields, b: Partial<Fields>): boolean =>
	a.name === b.name &&
	a.body.text === (b.body?.text ?? "") &&
	a.startLabel === (b.startLabel ?? "") &&
	a.endLabel === (b.endLabel ?? "") &&
	a.released === (b.released ?? false);

/** Import (or with `dryRun`, count) the archived legacy `unreleased` rows. */
export async function importLegacyUnreleased({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<UnreleasedImportReport> {
	const report: UnreleasedImportReport = {
		created: 0,
		dryRun,
		read: 0,
		released: 0,
		skipped: { invalid: 0, noName: 0 },
		unchanged: 0,
		updated: 0,
	};
	const rows = await mongoose.connection
		.collection(LEGACY_UNRELEASED)
		.find(
			{},
			{
				projection: {
					_id: 0,
					alias: 1,
					content: 1,
					end: 1,
					legacyId: 1,
					name: 1,
					released: 1,
					start: 1,
				},
			}
		)
		.sort({ legacyId: 1 })
		.toArray();
	report.read = rows.length;
	const existing = new Map(
		(
			await UnreleasedEntryModel.collection
				.find<Partial<Fields> & { legacyId: number }>(
					IMPORTED_UNRELEASED_FILTER,
					{
						projection: {
							body: 1,
							endLabel: 1,
							legacyId: 1,
							name: 1,
							released: 1,
							startLabel: 1,
						},
					}
				)
				.toArray()
		).map((d) => [d.legacyId, d])
	);
	const taken = new Set(
		(await UnreleasedEntryModel.find({}, { slug: 1 }).lean()).map((d) => d.slug)
	);
	const ops: Parameters<typeof UnreleasedEntryModel.bulkWrite>[0] = [];
	for (const raw of rows) {
		const parsed = archiveRow.safeParse(raw);
		if (!parsed.success) {
			report.skipped.invalid += 1;
			continue;
		}
		const row = parsed.data;
		const fields: Fields = {
			body: { format: UPDATE_BODY_FORMAT, text: row.content.trim() },
			endLabel: row.end.trim(),
			name: row.name.trim(),
			released: row.released,
			startLabel: row.start.trim(),
		};
		if (!fields.name) {
			report.skipped.noName += 1;
			continue;
		}
		if (fields.released) {
			report.released += 1;
		}
		const old = existing.get(row.legacyId);
		if (old && same(fields, old)) {
			report.unchanged += 1;
			continue;
		}
		if (old) {
			report.updated += 1;
			ops.push({
				updateOne: {
					filter: { legacyId: row.legacyId },
					update: { $set: fields },
				},
			});
			continue;
		}
		report.created += 1;
		const slug = freeSlug(
			unreleasedSlug(row.alias.trim() || fields.name),
			row.legacyId,
			taken
		);
		taken.add(slug);
		ops.push({
			updateOne: {
				filter: { legacyId: row.legacyId },
				update: { $set: fields, $setOnInsert: { slug } },
				upsert: true,
			},
		});
	}
	if (!dryRun && ops.length > 0) {
		await UnreleasedEntryModel.bulkWrite(ops, { ordered: true });
	}
	return report;
}

/** The imported rows (numeric legacy id); hype's own rows have none. */

/** Delete every imported row (or with `dryRun`, count them). */
export async function undoLegacyUnreleased({
	dryRun = false,
}: {
	dryRun?: boolean;
} = {}): Promise<{ deleted: number; dryRun: boolean }> {
	if (dryRun) {
		return {
			deleted: await UnreleasedEntryModel.collection.countDocuments(
				IMPORTED_UNRELEASED_FILTER
			),
			dryRun,
		};
	}
	const res = await UnreleasedEntryModel.collection.deleteMany(
		IMPORTED_UNRELEASED_FILTER
	);
	return { deleted: res.deletedCount, dryRun };
}
