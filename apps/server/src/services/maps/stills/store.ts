// Map stills (titantf/titan#969): a chosen picture becomes a WebP of up to
// 2560 px on titan's media bucket and a `scraped` MapShot, and the map's
// cover is set (rules.ts `coverAfterScrape`). sharp comes from apps/web,
// where Next.js has it, so the server adds no dependency.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

import { MapEntryModel, MapShotModel } from "@hype/db";
import { S3Client } from "bun";
import type { Types } from "mongoose";

import {
	type CoverShot,
	type Crop,
	coverAfterScrape,
	STILL_WIDTH,
} from "./rules";

const QUALITY = 86;
const WEBP_EFFORT = 6;
const HEX = 16;
const KEY_HASH_LENGTH = 12;

interface SharpChain {
	extract: (part: Crop) => SharpChain;
	metadata: () => Promise<{ height?: number; width?: number }>;
	raw: () => SharpChain;
	removeAlpha: () => SharpChain;
	resize: (
		width: number,
		height?: number,
		options?: { withoutEnlargement?: boolean }
	) => SharpChain;
	toBuffer: () => Promise<Buffer>;
	webp: (options: { effort: number; quality: number }) => SharpChain;
}
type Sharp = (input: Uint8Array) => SharpChain;

const ROOT = resolve(import.meta.dir, "../../../../../..");
let sharpModule: Sharp | null = null;
const sharp = (input: Uint8Array): SharpChain => {
	sharpModule ??= createRequire(join(ROOT, "apps/web/package.json"))(
		"sharp"
	) as Sharp;
	return sharpModule(input);
};

/** Pixels of a picture. */
export async function measure(
	bytes: Uint8Array
): Promise<{ height: number; width: number }> {
	const { height = 0, width = 0 } = await sharp(bytes).metadata();
	return { height, width };
}

export interface Still {
	bytes: Uint8Array;
	height: number;
	/** Average colour `#rrggbb`, painted while the picture loads. */
	tint: string;
	width: number;
}

/** A source picture, or a part of it, as the map's still: WebP, at most STILL_WIDTH wide. */
export async function encodeStill(
	source: Uint8Array,
	crop?: Crop
): Promise<Still> {
	const picture = crop ? sharp(source).extract(crop) : sharp(source);
	const webp = new Uint8Array(
		await picture
			.resize(STILL_WIDTH, undefined, { withoutEnlargement: true })
			.webp({ effort: WEBP_EFFORT, quality: QUALITY })
			.toBuffer()
	);
	const [size, pixel] = await Promise.all([
		measure(webp),
		sharp(webp).resize(1, 1).removeAlpha().raw().toBuffer(),
	]);
	const tint = `#${[...pixel.subarray(0, 3)]
		.map((c) => c.toString(HEX).padStart(2, "0"))
		.join("")}`;
	return { bytes: webp, ...size, tint };
}

export interface MediaBucket {
	/** Writes and deletes a probe object: fails early on a bad key or bucket. */
	probe: () => Promise<void>;
	publicUrl: (key: string) => string;
	put: (key: string, bytes: Uint8Array) => Promise<void>;
}

const TRAILING_SLASHES = /\/+$/u;

/** The media bucket of the MEDIA_S3_* and MEDIA_PUBLIC_URL settings, or null. */
export function mediaBucketFrom(
	env: Record<string, string | undefined>
): MediaBucket | null {
	const endpoint = env.MEDIA_S3_ENDPOINT?.trim();
	const accessKeyId = env.MEDIA_S3_ACCESS_KEY_ID?.trim();
	const secretAccessKey = env.MEDIA_S3_SECRET_ACCESS_KEY?.trim();
	const bucket = env.MEDIA_S3_BUCKET?.trim();
	const base = env.MEDIA_PUBLIC_URL?.trim().replace(TRAILING_SLASHES, "");
	if (!(endpoint && accessKeyId && secretAccessKey && bucket && base)) {
		return null;
	}
	const client = new S3Client({
		accessKeyId,
		bucket,
		endpoint,
		secretAccessKey,
	});
	return {
		async probe() {
			const key = "maps/stills-probe.txt";
			await client.write(key, "map stills probe", { type: "text/plain" });
			await client.delete(key);
		},
		publicUrl: (key) => `${base}/${key}`,
		async put(key, bytes) {
			await client.write(key, bytes, { type: "image/webp" });
		},
	};
}

/** The bucket key of a scraped still: one per map, source and version. */
export function scrapedKey(mapName: string, version: string): string {
	const hash = createHash("sha1")
		.update(version)
		.digest("hex")
		.slice(0, KEY_HASH_LENGTH);
	const source = version.split(":")[0] ?? "source";
	return `maps/${mapName}/scraped/${source}-${hash}.webp`;
}

/** Source versions already scraped for a map, hidden ones too (staff hid them). */
export async function scrapedVersions(mapName: string): Promise<Set<string>> {
	const versions = await MapShotModel.distinct("sourceVersion", {
		kind: "scraped",
		mapName,
	});
	return new Set(versions.filter((v): v is string => typeof v === "string"));
}

export interface ScrapedShot {
	/** Credit line: "Steam Workshop: <item>", "TF2 Wiki: <file>" and so on. */
	caption: string;
	mapName: string;
	sourceUrl: string;
	sourceVersion: string;
	still: Still;
}

interface ShotRow {
	_id: Types.ObjectId;
	kind: string;
	status: string;
	url: string;
}

export interface SaveOptions {
	/** Picked by hand (./picks.ts): comes before the drawn stills. */
	byHand: boolean;
	/** May become the map's cover (the first picture of a list). */
	cover: boolean;
	/** Source versions of the map's other current pictures: they stay. */
	keep: readonly string[];
}

/** Stores the still and its MapShot, hides the map's older scraped ones, sets the cover. */
export async function saveScraped(
	bucket: MediaBucket,
	shot: ScrapedShot,
	{ byHand, cover, keep }: SaveOptions
): Promise<{ coverSet: boolean }> {
	const objectKey = scrapedKey(shot.mapName, shot.sourceVersion);
	await bucket.put(objectKey, shot.still.bytes);
	const now = new Date();
	const saved = await MapShotModel.findOneAndUpdate(
		{ objectKey },
		{
			$set: {
				bspCrc: null,
				camera: shot.caption,
				height: shot.still.height,
				kind: "scraped",
				mapName: shot.mapName,
				sourceUrl: shot.sourceUrl,
				sourceVersion: shot.sourceVersion,
				status: "approved",
				takenAt: now,
				tint: shot.still.tint,
				url: bucket.publicUrl(objectKey),
				width: shot.still.width,
			},
		},
		{ projection: { _id: 1 }, returnDocument: "after", upsert: true }
	).lean<{ _id: Types.ObjectId }>();
	if (!saved) {
		throw new Error(`${shot.mapName}: the MapShot was not saved`);
	}
	await MapShotModel.updateMany(
		{
			_id: { $ne: saved._id },
			kind: "scraped",
			mapName: shot.mapName,
			sourceVersion: { $nin: keep },
			status: "approved",
		},
		{ $set: { status: "hidden" } }
	);
	return {
		coverSet:
			cover && (await setCover(shot.mapName, String(saved._id), byHand)),
	};
}

/** Sets the cover after a new picture; true when it changed or already shows. */
export async function setCover(
	mapName: string,
	newId: string,
	byHand = false
): Promise<boolean> {
	const [entry, rows] = await Promise.all([
		MapEntryModel.findOne({ name: mapName }, { coverId: 1 }).lean<{
			coverId?: Types.ObjectId | null;
		}>(),
		MapShotModel.find(
			{ mapName, status: "approved" },
			{ kind: 1, status: 1, url: 1 }
		)
			.sort({ takenAt: -1 })
			.lean<ShotRow[]>(),
	]);
	const shots: CoverShot[] = rows.map((r) => ({
		id: String(r._id),
		kind: r.kind,
		status: r.status,
		url: r.url,
	}));
	const coverId = entry?.coverId ? String(entry.coverId) : null;
	const next = coverAfterScrape(coverId, shots, newId, byHand);
	if (!next) {
		return false;
	}
	// A map without a record whose best picture is the new one already
	// shows it (list-sources.ts `coverOf`): no record is made for it. One picked
	// by hand needs the record, or a drawn still would show.
	if (!(entry || byHand) && next === newId) {
		return true;
	}
	await MapEntryModel.updateOne(
		{ name: mapName },
		{ $set: { coverId: next } },
		{ upsert: true }
	);
	return true;
}
