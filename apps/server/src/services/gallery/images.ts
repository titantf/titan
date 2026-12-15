// The picture walls' rows (GalleryImage): add, hide and the public read.
// Files are on R2 (./images-keys.ts); this module only touches the database.
//   addGalleryImage   one picture (archive import, accepted submission)
//   hideGalleryImage  staff take a picture off the wall
//   listGallery       GET /api/gallery/:set, newest first, by cursor
import {
	GALLERY_CAPTION_MAX,
	GALLERY_NAME_MAX,
	type GalleryPage,
	type GalleryQuery,
	type GallerySetId,
	gallerySetSchema,
} from "@hype/contracts/gallery";
import { GalleryImageModel, mongoose } from "@hype/db";
import { z } from "zod";

import { galleryExtOf, isGalleryKey } from "./images-keys";

export {
	GALLERY_CACHE_CONTROL,
	GALLERY_MEDIA_BASE,
	GALLERY_WIDTHS,
	galleryExtOf,
	galleryKeyOf,
	galleryManifestKey,
	galleryObjectKeys,
} from "./images-keys";

const COLOR_RE = /^#[0-9a-f]{6}$/i;
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

export const addGalleryImageSchema = z.object({
	caption: z.string().trim().max(GALLERY_CAPTION_MAX).optional(),
	color: z.string().regex(COLOR_RE),
	credit: z
		.object({
			name: z.string().trim().min(1).max(64),
			steamId: z.string().max(32).optional(),
			userId: z.string().regex(OBJECT_ID_RE).optional(),
		})
		.optional(),
	ext: z.string().refine((ext) => galleryExtOf(ext) !== null, "Bad file type"),
	height: z.number().int().min(1).max(20_000),
	key: z.string().refine(isGalleryKey, "Bad key"),
	map: z.string().trim().max(100).optional(),
	name: z.string().trim().min(1).max(GALLERY_NAME_MAX),
	set: gallerySetSchema,
	size: z.number().int().min(0).optional(),
	source: z.enum(["archive", "submission"]),
	takenAt: z.coerce.date(),
	width: z.number().int().min(1).max(20_000),
});
export type AddGalleryImageInput = z.input<typeof addGalleryImageSchema>;

const isDuplicate = (error: unknown) =>
	error instanceof mongoose.mongo.MongoServerError && error.code === 11_000;

/**
 * Adds a picture to a wall. Idempotent per (set, key): the same file added
 * again (a re-run import, a double approve) returns the existing row's id and
 * changes nothing. Throws a ZodError on bad input.
 */
export async function addGalleryImage(
	input: AddGalleryImageInput
): Promise<{ created: boolean; id: string }> {
	const row = addGalleryImageSchema.parse(input);
	const doc = { ...row, ext: galleryExtOf(row.ext) ?? "jpg", hidden: false };
	try {
		const created = await GalleryImageModel.create(doc);
		return { created: true, id: created._id.toString() };
	} catch (error) {
		if (!isDuplicate(error)) {
			throw error;
		}
		const found = await GalleryImageModel.findOne(
			{ key: row.key, set: row.set },
			{ _id: 1 }
		).lean();
		if (!found) {
			throw error;
		}
		return { created: false, id: found._id.toString() };
	}
}

/**
 * Takes a picture off its wall (it stays in the database and on R2). False
 * when there is no such picture or it was hidden already.
 */
export async function hideGalleryImage(
	id: string,
	actorId: string
): Promise<boolean> {
	if (!(OBJECT_ID_RE.test(id) && OBJECT_ID_RE.test(actorId))) {
		return false;
	}
	const { modifiedCount } = await GalleryImageModel.updateOne(
		{ _id: id, hidden: false },
		{ $set: { hidden: true, hiddenAt: new Date(), hiddenBy: actorId } }
	);
	return modifiedCount === 1;
}

/** Puts a hidden picture back on its wall. */
export async function unhideGalleryImage(id: string): Promise<boolean> {
	if (!OBJECT_ID_RE.test(id)) {
		return false;
	}
	const { modifiedCount } = await GalleryImageModel.updateOne(
		{ _id: id, hidden: true },
		{ $set: { hidden: false }, $unset: { hiddenAt: 1, hiddenBy: 1 } }
	);
	return modifiedCount === 1;
}

/* ---------------------------------------------------------------------- */
/* The public read                                                         */
/* ---------------------------------------------------------------------- */

interface Cursor {
	id: string;
	time: number;
}

/** `<takenAt ms>_<id>`: the last row of the page before. */
export const encodeCursor = (cursor: Cursor): string =>
	`${cursor.time.toString(36)}_${cursor.id}`;

export function decodeCursor(text: string | undefined): Cursor | null {
	const [time, id] = text?.split("_") ?? [];
	const ms = time ? Number.parseInt(time, 36) : Number.NaN;
	return id && OBJECT_ID_RE.test(id) && Number.isFinite(ms)
		? { id, time: ms }
		: null;
}

interface Summary {
	from: string | null;
	to: string | null;
	total: number;
	years: Record<string, number>;
}

/** Count, first and last date and pictures per year of a set's wall. */
async function summarize(set: GallerySetId): Promise<Summary> {
	const rows = await GalleryImageModel.aggregate<{
		_id: number;
		count: number;
		from: Date;
		to: Date;
	}>([
		{ $match: { hidden: false, set } },
		{
			$group: {
				_id: { $year: "$takenAt" },
				count: { $sum: 1 },
				from: { $min: "$takenAt" },
				to: { $max: "$takenAt" },
			},
		},
		{ $sort: { _id: 1 } },
	]);
	const first = rows.at(0);
	const last = rows.at(-1);
	return {
		from: first ? first.from.toISOString() : null,
		to: last ? last.to.toISOString() : null,
		total: rows.reduce((sum, row) => sum + row.count, 0),
		years: Object.fromEntries(rows.map((row) => [String(row._id), row.count])),
	};
}

const yearRange = (year: number) => ({
	$gte: new Date(Date.UTC(year, 0, 1)),
	$lt: new Date(Date.UTC(year + 1, 0, 1)),
});

/**
 * One page of a wall, newest first, with the set's totals. Hidden pictures
 * are left out. `cursor` continues after the last row of the page before.
 */
export async function listGallery(
	set: GallerySetId,
	query: GalleryQuery
): Promise<GalleryPage> {
	const after = decodeCursor(query.cursor);
	const filter: Record<string, unknown> = { hidden: false, set };
	const and: Record<string, unknown>[] = [];
	if (query.year) {
		and.push({ takenAt: yearRange(query.year) });
	}
	if (after) {
		const time = new Date(after.time);
		and.push({
			$or: [
				{ takenAt: { $lt: time } },
				{ _id: { $lt: new mongoose.Types.ObjectId(after.id) }, takenAt: time },
			],
		});
	}
	if (and.length > 0) {
		filter.$and = and;
	}
	const [rows, summary] = await Promise.all([
		GalleryImageModel.find(filter)
			.sort({ takenAt: -1, _id: -1 })
			.limit(query.limit + 1)
			.lean(),
		summarize(set),
	]);
	const page = rows.slice(0, query.limit);
	const last = page.at(-1);
	return {
		...summary,
		images: page.map((row) => ({
			...(row.caption ? { caption: row.caption } : {}),
			color: row.color ?? "#808080",
			...(row.credit
				? {
						credit: {
							name: row.credit.name,
							...(row.credit.userId
								? { userId: row.credit.userId.toString() }
								: {}),
						},
					}
				: {}),
			date: row.takenAt.toISOString(),
			height: row.height,
			id: row.key,
			...(row.map ? { map: row.map } : {}),
			name: row.name,
			width: row.width,
		})),
		nextCursor:
			rows.length > query.limit && last
				? encodeCursor({
						id: last._id.toString(),
						time: last.takenAt.getTime(),
					})
				: null,
		set,
	};
}
