// The rows of the picture walls and the maps' galleries (GalleryImage): add,
// hide and the public read.
// Files are on R2 (./images-keys.ts); this module only touches the database.
//   addGalleryImage   one picture (archive import, accepted submission)
//   hideGalleryImage  staff take a picture off the wall
//   listGallery       GET /api/gallery/:set, newest first, by cursor
import {
	GALLERY_CAPTION_MAX,
	GALLERY_NAME_MAX,
	type GalleryPage,
	type GalleryQuery,
	type GalleryStoredSetId,
	galleryStoredSetSchema,
} from "@hype/contracts/gallery";
import { GalleryImageModel, mongoose } from "@hype/db";
import { InvalidCursorError } from "@hype/db/lib/pagination";
import { isObjectIdString } from "@hype/db/lib/text";
import { z } from "zod";

import { withdrawScreenshot } from "../social/moment-events-more";
import { galleryExtOf, isGalleryKey } from "./images-keys";
import { dropMapThumbnail } from "./map-thumbnail";

export {
	GALLERY_CACHE_CONTROL,
	GALLERY_MEDIA_BASE,
	GALLERY_WIDTHS,
	galleryExtOf,
	galleryKeyOf,
	galleryManifestKey,
	galleryObjectKeys,
	galleryVideoKey,
} from "./images-keys";

const COLOR_RE = /^#[0-9a-f]{6}$/i;

export const addGalleryImageSchema = z.object({
	caption: z.string().trim().max(GALLERY_CAPTION_MAX).optional(),
	color: z.string().regex(COLOR_RE),
	credit: z
		.object({
			name: z.string().trim().min(1).max(64),
			steamId: z.string().max(32).optional(),
			userId: z.string().refine(isObjectIdString).optional(),
		})
		.optional(),
	ext: z.string().refine((ext) => galleryExtOf(ext) !== null, "Bad file type"),
	height: z.number().int().min(1).max(20_000),
	key: z.string().refine(isGalleryKey, "Bad key"),
	map: z.string().trim().max(100).optional(),
	name: z.string().trim().min(1).max(GALLERY_NAME_MAX),
	set: galleryStoredSetSchema,
	size: z.number().int().min(0).optional(),
	source: z.enum(["archive", "submission"]),
	takenAt: z.coerce.date(),
	/** Set on a video: the picture is its still. */
	video: z
		.object({
			bytes: z.number().int().min(1),
			seconds: z.number().int().min(0).optional(),
		})
		.optional(),
	width: z.number().int().min(1).max(20_000),
	year: z.number().int().min(2000).max(2100).optional(),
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
 * Takes a picture off its wall or out of its map's gallery (it stays in the
 * database and on R2). False when there is no such picture or it was hidden
 * already; the post and the thumbnail made of it go then too, in case the
 * first try stopped before them.
 */
export async function hideGalleryImage(
	id: string,
	actorId: string
): Promise<boolean> {
	if (!(isObjectIdString(id) && isObjectIdString(actorId))) {
		return false;
	}
	const { modifiedCount } = await GalleryImageModel.updateOne(
		{ _id: id, hidden: false },
		{ $set: { hidden: true, hiddenAt: new Date(), hiddenBy: actorId } }
	);
	const image = await GalleryImageModel.findOne({ _id: id, hidden: true })
		.select("key set")
		.lean<{ key: string; set: string } | null>();
	if (image?.set === "weare") {
		await withdrawScreenshot(image.key);
	}
	if (image?.set === "maps") {
		await dropMapThumbnail(image.key);
	}
	return modifiedCount === 1;
}

/** Puts a hidden picture back on its wall. */
export async function unhideGalleryImage(id: string): Promise<boolean> {
	if (!isObjectIdString(id)) {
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

/** Null without a cursor; one that is not ours is `400 INVALID_CURSOR`. */
export function decodeCursor(text: string | undefined): Cursor | null {
	if (!text) {
		return null;
	}
	const [time = "", id = ""] = text.split("_");
	const ms = new Date(Number.parseInt(time, 36)).getTime();
	if (!isObjectIdString(id) || Number.isNaN(ms)) {
		throw new InvalidCursorError();
	}
	return { id, time: ms };
}

interface Summary {
	from: string | null;
	to: string | null;
	total: number;
	years: Record<string, number>;
}

/** Count, first and last date and pictures per year of what `shown` matches. */
async function summarize(shown: Record<string, unknown>): Promise<Summary> {
	const rows = await GalleryImageModel.aggregate<{
		_id: number;
		count: number;
		from: Date;
		to: Date;
	}>([
		{ $match: shown },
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
 * One page of a set, newest first, with its totals (`map`: of that map
 * alone). Hidden pictures are left out. `cursor` continues after the last
 * row of the page before;
 * `order: "added"` is one page of what was put on the wall last.
 */
export async function listGallery(
	set: GalleryStoredSetId,
	query: GalleryQuery
): Promise<GalleryPage> {
	const byAdded = query.order === "added";
	const after = byAdded ? null : decodeCursor(query.cursor);
	const shown: Record<string, unknown> = {
		hidden: false,
		...(query.map ? { map: query.map.toLowerCase() } : {}),
		set,
	};
	const filter = { ...shown };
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
			.sort(byAdded ? { _id: -1 } : { takenAt: -1, _id: -1 })
			.limit(query.limit + 1)
			.lean(),
		summarize(shown),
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
			...(row.thumbnail ? { thumbnail: true } : {}),
			...(row.video
				? {
						video: {
							bytes: row.video.bytes,
							...(row.video.seconds ? { seconds: row.video.seconds } : {}),
						},
					}
				: {}),
			width: row.width,
			...(row.year ? { year: row.year } : {}),
		})),
		nextCursor:
			!byAdded && rows.length > query.limit && last
				? encodeCursor({
						id: last._id.toString(),
						time: last.takenAt.getTime(),
					})
				: null,
		set,
	};
}
