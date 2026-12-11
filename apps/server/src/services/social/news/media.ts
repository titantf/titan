// Bot pictures kept on the site: an upload from staff, or the feed's own
// picture copied once through the guarded fetcher. Never hotlinked. Only
// PNG, JPEG and WebP, recognised by their bytes (the declared type is not
// trusted; SVG is never accepted). A stored picture is served from
// `/api/social/news/media/<id>`; one nobody saved with a feed expires.
import { createHash } from "node:crypto";

import { NEWS_PICTURE_MAX_BYTES } from "@hype/contracts/news-limits";
import type { mongoose } from "@hype/db";
import { NewsMediaModel } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { FeedFetchError } from "./errors";
import type { FetchDeps } from "./fetch";
import { defaultFetchDeps, guardedFetch } from "./fetch";
import { PICTURE_TIMEOUT_MS } from "./schedule";

export const MEDIA_PATH = "/api/social/news/media/";
/** An unsaved upload or a replaced picture is removed after this long. */
export const MEDIA_UNUSED_TTL_MS = 24 * 3_600_000;

export type PictureType = "image/jpeg" | "image/png" | "image/webp";

/** The picture type from the first bytes, or null. */
export function sniffPicture(bytes: Uint8Array): PictureType | null {
	const at = (i: number) => bytes[i] ?? -1;
	if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) {
		return "image/png";
	}
	if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) {
		return "image/jpeg";
	}
	const riff = String.fromCharCode(at(0), at(1), at(2), at(3));
	const webp = String.fromCharCode(at(8), at(9), at(10), at(11));
	return riff === "RIFF" && webp === "WEBP" ? "image/webp" : null;
}

export class PictureError extends FeedFetchError {}

/** Stores picture bytes as an unsaved picture; returns its site path. */
export async function storePicture(bytes: Uint8Array): Promise<string> {
	if (bytes.length === 0 || bytes.length > NEWS_PICTURE_MAX_BYTES) {
		throw new PictureError(
			"TOO_LARGE",
			`Use a picture of at most ${NEWS_PICTURE_MAX_BYTES / 1024} KB.`
		);
	}
	const type = sniffPicture(bytes);
	if (!type) {
		throw new PictureError("NOT_A_FEED", "Use a PNG, JPG or WebP picture.");
	}
	const data = Buffer.from(bytes);
	const doc = await NewsMediaModel.create({
		bytes: data.length,
		contentType: type,
		data,
		expiresAt: new Date(Date.now() + MEDIA_UNUSED_TTL_MS),
		sha256: createHash("sha256").update(data).digest("hex"),
	});
	return `${MEDIA_PATH}${doc._id}`;
}

/** Copies the feed's own picture to the site. Null when it cannot be used. */
export async function copyFeedPicture(
	url: string,
	deps: FetchDeps = defaultFetchDeps
): Promise<string | null> {
	try {
		const res = await guardedFetch(
			{
				accept: "image/png, image/jpeg, image/webp",
				maxBytes: NEWS_PICTURE_MAX_BYTES,
				timeoutMs: PICTURE_TIMEOUT_MS,
				url,
			},
			deps
		);
		return res.notModified ? null : await storePicture(res.body);
	} catch (error) {
		if (error instanceof FeedFetchError) {
			return null;
		}
		throw error;
	}
}

/** The media id inside a stored picture's path, or null for anything else. */
export function mediaIdOf(picture: string | null | undefined): string | null {
	if (!picture?.startsWith(MEDIA_PATH)) {
		return null;
	}
	const id = picture.slice(MEDIA_PATH.length);
	return isObjectIdString(id) ? id : null;
}

/**
 * A picture staff may save: null, or one of our stored pictures that exists.
 * Anything else is refused (no outside addresses, no hotlinks).
 */
export async function assertStoredPicture(
	picture: string | null
): Promise<void> {
	if (picture === null) {
		return;
	}
	const id = mediaIdOf(picture);
	if (!(id && (await NewsMediaModel.exists({ _id: id })))) {
		throw new PictureError(
			"BAD_ADDRESS",
			"Upload the picture again: this one is not stored on the site."
		);
	}
}

/**
 * Keeps the bot's new picture for good and lets the old one expire.
 * Runs with the feed save (same session).
 */
export async function attachPicture(
	botId: mongoose.Types.ObjectId,
	next: string | null,
	previous: string | null,
	session?: mongoose.ClientSession
): Promise<void> {
	const opts = session ? { session } : {};
	const nextId = mediaIdOf(next);
	const previousId = mediaIdOf(previous);
	if (nextId) {
		await NewsMediaModel.updateOne(
			{ _id: nextId },
			{ $set: { botId }, $unset: { expiresAt: 1 } },
			opts
		);
	}
	if (previousId && previousId !== nextId) {
		await NewsMediaModel.updateOne(
			{ _id: previousId },
			{ $set: { expiresAt: new Date(Date.now() + MEDIA_UNUSED_TTL_MS) } },
			opts
		);
	}
}

/** A lean Buffer field comes back as a BSON Binary. */
function asBuffer(value: unknown): Buffer {
	if (Buffer.isBuffer(value)) {
		return value;
	}
	const binary = value as { buffer?: Uint8Array };
	return Buffer.from(binary.buffer ?? new Uint8Array());
}

/** A stored picture's bytes for the media route, or null. */
export async function loadPicture(
	id: string
): Promise<{ contentType: string; data: Buffer; sha256: string } | null> {
	const doc = await NewsMediaModel.findById(id)
		.select("contentType data sha256")
		.lean();
	if (!doc) {
		return null;
	}
	return {
		contentType: doc.contentType,
		data: asBuffer(doc.data),
		sha256: doc.sha256,
	};
}
