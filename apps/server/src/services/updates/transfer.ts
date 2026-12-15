// JSON export of the updates collection and its loader (the dev seed). The
// export holds every row as stored (body source text included) and the
// pictures the rows use, so another dev database gets the same hub without
// fetching anything from Steam. Rows that point at hype records are exported
// for reference but not loaded: their records differ per database, so the
// loader runs the hype sync for the target database's own records instead.
import {
	UPDATE_MEDIA_KINDS,
	updateRefKindSchema,
	updateSourceKindSchema,
	updateTypeSchema,
} from "@hype/contracts/updates";
import { UpdateEntryModel } from "@hype/db";
import { z } from "zod";

import { syncHypeRecords } from "./hype-sync";
import { readImage, storeImage } from "./media";
import { type EntryRow, upsertEntry } from "./upsert";
import { storedVideos } from "./videos";

export const EXPORT_VERSION = 1;

/** Sources whose rows carry their own content (loaded by the seed). */
const SELF_CONTAINED = new Set(["steam", "legacy"]);

const iso = z.iso.datetime();

/** A video: `{ url, canEmbed }`, or a bare URL in exports made before the
 * embed check (embeddable until the next Steam import asks the host). */
const exportVideoSchema = z
	.union([z.string(), z.object({ canEmbed: z.boolean(), url: z.string() })])
	.transform((v) => (typeof v === "string" ? { canEmbed: true, url: v } : v));

const exportRowSchema = z.object({
	/** Missing in exports made before authors were imported. */
	author: z.string().nullable().default(null),
	body: z.object({ format: z.string(), text: z.string() }).nullable(),
	cover: z.object({ alt: z.string(), url: z.string() }).nullable(),
	date: iso,
	editedAt: iso.nullable(),
	major: z.boolean(),
	media: z.array(
		z.object({
			kind: z.enum(UPDATE_MEDIA_KINDS),
			originalUrl: z.string(),
			sha256: z.string(),
			url: z.string(),
		})
	),
	ref: z
		.object({
			id: z.string(),
			kind: updateRefKindSchema,
			path: z.string(),
			title: z.string(),
		})
		.nullable(),
	slug: z.string(),
	source: z.object({
		id: z.string(),
		kind: updateSourceKindSchema,
		url: z.string(),
	}),
	summary: z.string(),
	title: z.string(),
	type: updateTypeSchema,
	videos: z.array(exportVideoSchema),
});
export type ExportRow = z.output<typeof exportRowSchema>;

export const updatesExportSchema = z.object({
	entries: z.array(exportRowSchema),
	exportedAt: iso,
	/** Picture files kept next to the JSON in media/<file>. */
	media: z.array(z.object({ contentType: z.string(), file: z.string() })),
	version: z.literal(EXPORT_VERSION),
});
export type UpdatesExport = z.infer<typeof updatesExportSchema>;

const fileOf = (url: string) => url.slice(url.lastIndexOf("/") + 1);

/** Every row, oldest first, and the bytes of every picture they use. */
export async function exportUpdates(now = new Date()) {
	const rows = await UpdateEntryModel.find({}).sort({ date: 1, _id: 1 }).lean();
	const entries: ExportRow[] = rows.map((r) => ({
		author: r.author ?? null,
		body: r.body?.text
			? { format: r.body.format ?? "rich-text", text: r.body.text }
			: null,
		cover: r.cover?.url ? { alt: r.cover.alt ?? "", url: r.cover.url } : null,
		date: r.date.toISOString(),
		editedAt: r.editedAt ? r.editedAt.toISOString() : null,
		major: Boolean(r.major),
		media: r.media.map((m) => ({
			kind: m.kind as "emoticon" | "image",
			originalUrl: m.originalUrl,
			sha256: m.sha256,
			url: m.url,
		})),
		ref: r.ref
			? { ...r.ref, kind: r.ref.kind as NonNullable<ExportRow["ref"]>["kind"] }
			: null,
		slug: r.slug,
		source: { ...r.source, kind: r.source.kind as ExportRow["source"]["kind"] },
		summary: r.summary,
		title: r.title,
		type: r.type as ExportRow["type"],
		videos: storedVideos(r.videos),
	}));
	const files = [
		...new Set(entries.flatMap((e) => e.media.map((m) => fileOf(m.url)))),
	].sort();
	const pictures: { bytes: Uint8Array; contentType: string; file: string }[] =
		[];
	for (const file of files) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful of small files
		const image = await readImage(file);
		if (!image) {
			throw new Error(`picture ${file} is missing from storage`);
		}
		pictures.push({ ...image, file });
	}
	const data: UpdatesExport = {
		entries,
		exportedAt: now.toISOString(),
		media: pictures.map(({ contentType, file }) => ({ contentType, file })),
		version: EXPORT_VERSION,
	};
	return { data, pictures };
}

export interface LoadResult {
	created: number;
	hype: Awaited<ReturnType<typeof syncHypeRecords>>;
	pictures: number;
	skippedRefRows: number;
	unchanged: number;
	updated: number;
}

/**
 * Load an export into the connected database: the pictures, the rows that
 * carry their own content (slugs kept), then the hype sync for this
 * database's own blog posts, patch notes, events and seasonal pages.
 */
export async function loadUpdates(
	raw: unknown,
	readPicture: (file: string) => Promise<Uint8Array>
): Promise<LoadResult> {
	const data = updatesExportSchema.parse(raw);
	for (const { file } of data.media) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful of small files
		const stored = await storeImage(await readPicture(file));
		if (fileOf(stored.url) !== file) {
			throw new Error(`picture ${file} does not match its content hash`);
		}
	}
	const result: LoadResult = {
		created: 0,
		hype: { created: 0, removed: 0, unchanged: 0, updated: 0 },
		pictures: data.media.length,
		skippedRefRows: 0,
		unchanged: 0,
		updated: 0,
	};
	for (const entry of data.entries) {
		if (!SELF_CONTAINED.has(entry.source.kind)) {
			result.skippedRefRows += 1;
			continue;
		}
		const { slug, ...fields } = entry;
		const row: EntryRow = {
			...fields,
			date: new Date(fields.date),
			editedAt: fields.editedAt ? new Date(fields.editedAt) : null,
		};
		// biome-ignore lint/performance/noAwaitInLoops: one row at a time keeps slugs stable
		const outcome = await upsertEntry(row, () => Promise.resolve(slug));
		result[outcome] += 1;
	}
	result.hype = await syncHypeRecords();
	return result;
}
