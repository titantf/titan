// The archive import: loads a set's manifest (made when the old mini-sites'
// pictures were copied to R2, `gallery/<set>/manifest.json`) into
// GalleryImage. Idempotent: a re-run updates the stored facts of each
// picture and adds what is missing; it never un-hides a hidden picture and
// never touches submissions.
import {
	GALLERY_SETS,
	type GallerySetId,
	gallerySetSchema,
} from "@hype/contracts/gallery";
import { GalleryImageModel } from "@hype/db";
import { z } from "zod";

import { addGalleryImageSchema } from "./images";
import { GALLERY_MEDIA_BASE, galleryExtOf } from "./images-keys";

const manifestRowSchema = addGalleryImageSchema
	.pick({
		color: true,
		ext: true,
		height: true,
		key: true,
		name: true,
		size: true,
		takenAt: true,
		width: true,
	})
	.extend({
		md5: z
			.string()
			.regex(/^[0-9a-f]{32}$/)
			.optional(),
	});

export const galleryManifestSchema = z.object({
	images: z.array(manifestRowSchema).max(50_000),
	set: gallerySetSchema,
	version: z.literal(1),
});
export type GalleryManifest = z.input<typeof galleryManifestSchema>;

export interface GalleryImportResult {
	added: number;
	set: GallerySetId;
	total: number;
	updated: number;
}

const BATCH = 500;

/** Writes every row of a manifest (upsert by set and key). */
export async function importGalleryManifest(
	input: unknown
): Promise<GalleryImportResult> {
	const manifest = galleryManifestSchema.parse(input);
	const { set } = manifest;
	let added = 0;
	let updated = 0;
	for (let at = 0; at < manifest.images.length; at += BATCH) {
		const ops = manifest.images.slice(at, at + BATCH).map((row) => ({
			updateOne: {
				filter: { key: row.key, set },
				update: {
					$set: {
						color: row.color,
						ext: galleryExtOf(row.ext) ?? "jpg",
						height: row.height,
						name: row.name,
						...(row.size === undefined ? {} : { size: row.size }),
						takenAt: row.takenAt,
						width: row.width,
					},
					$setOnInsert: { hidden: false, source: "archive" as const },
				},
				upsert: true,
			},
		}));
		// biome-ignore lint/performance/noAwaitInLoops: batches in order, bounded memory
		const result = await GalleryImageModel.bulkWrite(ops, { ordered: false });
		added += result.upsertedCount;
		updated += result.modifiedCount;
	}
	return { added, set, total: manifest.images.length, updated };
}

/** Address of a set's manifest under the public media base. */
export const galleryManifestUrl = (
	set: GallerySetId,
	base = GALLERY_MEDIA_BASE
): string => `${base}/${set}/manifest.json`;

/** Downloads and imports the manifest of every set (or the given ones). */
export async function importGalleryArchive(
	options: {
		base?: string;
		fetcher?: typeof fetch;
		sets?: readonly GallerySetId[];
	} = {}
): Promise<GalleryImportResult[]> {
	const fetcher = options.fetcher ?? fetch;
	const results: GalleryImportResult[] = [];
	for (const set of options.sets ?? GALLERY_SETS) {
		const url = galleryManifestUrl(set, options.base);
		// biome-ignore lint/performance/noAwaitInLoops: one set after the other
		const res = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
		if (!res.ok) {
			throw new Error(`${url}: HTTP ${res.status}`);
		}
		const manifest = (await res.json()) as { set?: unknown };
		if (manifest.set !== set) {
			throw new Error(`${url}: manifest is for "${String(manifest.set)}"`);
		}
		results.push(await importGalleryManifest(manifest));
	}
	return results;
}
