// Map stills drawn from the map files (titantf/titan#969): what the renderer
// (scripts/game/mapstills) wrote becomes `spectator` MapShots on the media
// bucket. The best view of a map is its newest shot, so it leads the page and
// becomes the cover.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { isMenuPicture } from "@hype/contracts/maps-cover";
import { MapShotModel } from "@hype/db";
import type { Types } from "mongoose";
import { z } from "zod";

import { STILL_PICKS } from "./picks";
import { type MediaBucket, setCover } from "./store";

/**
 * The renderer's own mark for a view that shows the map well (GOOD in
 * mapstills/pick.py). A view under it is mostly a small room or a wall.
 */
const GOOD_SCORE = 2.3;
const KEY_HASH_LENGTH = 12;
const SECOND_MS = 1000;

const stillSchema = z.object({
	file: z.string().regex(/^\d+\.webp$/u),
	height: z.number().int().positive(),
	score: z.number(),
	tint: z.string().regex(/^#[0-9a-f]{6}$/u),
	width: z.number().int().positive(),
});

/** `stills.json` of one map, best view first. */
export const renderSchema = z.object({
	crc: z.string().regex(/^[0-9a-f]{8}$/u),
	map: z.string().regex(/^[a-z0-9_.-]{1,64}$/u),
	stills: z.array(stillSchema),
});
export type MapRender = z.infer<typeof renderSchema>;

interface HeldShot {
	kind: string;
	status: string;
	url: string;
}

/**
 * The views to save. A map that already has a picture from inside (staff's or
 * its maker's) only takes good ones; for any other map a plain view is still
 * better than a logo card or nothing.
 */
export function viewsToSave(
	render: MapRender,
	held: readonly HeldShot[]
): MapRender["stills"] {
	const hasInside = held.some(
		(shot) =>
			shot.status === "approved" &&
			(shot.kind === "upload" || shot.kind === "scraped") &&
			!isMenuPicture(shot.url)
	);
	return hasInside
		? render.stills.filter((still) => still.score >= GOOD_SCORE)
		: render.stills;
}

/** Bucket key of a drawn still: one per map version and picture. */
export function renderKey(render: MapRender, bytes: Uint8Array): string {
	const hash = createHash("sha1")
		.update(bytes)
		.digest("hex")
		.slice(0, KEY_HASH_LENGTH);
	return `maps/${render.map}/${render.crc}/spectator-${hash}.webp`;
}

export interface RenderResult {
	coverSet: boolean;
	hidden: number;
	saved: number;
}

/**
 * Saves one map's drawn stills and hides its older drawn ones. A still staff
 * hid stays hidden. Without a bucket (dry run) it only counts.
 */
export async function saveRender(
	folder: string,
	render: MapRender,
	bucket: MediaBucket | null
): Promise<RenderResult> {
	const held = await MapShotModel.find(
		{ mapName: render.map },
		{ kind: 1, objectKey: 1, status: 1, url: 1 }
	).lean<(HeldShot & { _id: Types.ObjectId; objectKey: string })[]>();
	const files = await Promise.all(
		viewsToSave(render, held).map(async (still) => {
			const bytes = new Uint8Array(await readFile(join(folder, still.file)));
			return { bytes, objectKey: renderKey(render, bytes), still };
		})
	);
	if (files.length === 0) {
		return { coverSet: false, hidden: 0, saved: 0 };
	}
	const keys = new Set(files.map((file) => file.objectKey));
	const old = held.filter(
		(shot) =>
			shot.kind === "spectator" &&
			shot.status === "approved" &&
			!keys.has(shot.objectKey)
	);
	if (!bucket) {
		return { coverSet: false, hidden: old.length, saved: files.length };
	}
	await Promise.all(files.map((f) => bucket.put(f.objectKey, f.bytes)));
	const now = Date.now();
	const rows = await Promise.all(
		files.map(({ objectKey, still }, at) =>
			MapShotModel.findOneAndUpdate(
				{ objectKey },
				{
					$set: {
						bspCrc: render.crc,
						camera: null,
						height: still.height,
						kind: "spectator",
						mapName: render.map,
						// Lists show the newest first: the best view leads.
						takenAt: new Date(now - at * SECOND_MS),
						tint: still.tint,
						url: bucket.publicUrl(objectKey),
						width: still.width,
					},
					$setOnInsert: { status: "approved" },
				},
				{ projection: { status: 1 }, returnDocument: "after", upsert: true }
			).lean<{ _id: Types.ObjectId; status: string }>()
		)
	);
	await MapShotModel.updateMany(
		{ _id: { $in: old.map((shot) => shot._id) } },
		{ $set: { status: "hidden" } }
	);
	// A picture picked by hand stays the cover (#5232).
	const picked =
		render.map in STILL_PICKS &&
		held.some((s) => s.kind === "scraped" && s.status === "approved");
	const best = picked
		? undefined
		: rows.find((row) => row?.status === "approved");
	return {
		coverSet: best ? await setCover(render.map, String(best._id)) : false,
		hidden: old.length,
		saved: files.length,
	};
}
