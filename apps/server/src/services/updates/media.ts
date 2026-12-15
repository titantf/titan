// Pictures of imported posts, kept on the site's upload storage by content
// hash (key `updates/<sha256>.<ext>`, the layout an R2 driver would use), so a
// picture used by several posts or seen again by a re-run is stored once.
// Only PNG, JPEG, WebP and GIF, recognised by their bytes. Served from
// /api/updates/media/<sha256>.<ext>.
import { createHash } from "node:crypto";

import { gridFsStorage, type UploadStorage } from "../../lib/upload-storage";
import { sniffPicture } from "../social/news/media";
import type { SteamFetch } from "./steam-client";

export const UPDATES_MEDIA_BUCKET = "updates_media";
export const UPDATES_MEDIA_PATH = "/api/updates/media/";
/** Largest picture the importer keeps. */
export const UPDATES_MEDIA_MAX_BYTES = 8 * 1024 * 1024;

const EXTENSIONS = {
	"image/gif": "gif",
	"image/jpeg": "jpg",
	"image/png": "png",
	"image/webp": "webp",
} as const;
type ImageType = keyof typeof EXTENSIONS;

/** A stored file name: the hash and the extension. */
export const MEDIA_FILE_RE = /^([a-f0-9]{64})\.(png|jpg|webp|gif)$/;
const HTTPS_RE = /^https:\/\//i;

let storage: UploadStorage = gridFsStorage(UPDATES_MEDIA_BUCKET);

/** Swap the storage (tests). Returns the previous one. */
export function setUpdatesMediaStorage(next: UploadStorage): UploadStorage {
	const previous = storage;
	storage = next;
	return previous;
}

const mediaKey = (file: string) => `updates/${file}`;

/** The picture type from the first bytes, or null. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
	const known = sniffPicture(bytes);
	if (known) {
		return known;
	}
	const head = String.fromCharCode(...bytes.slice(0, 6));
	return head === "GIF87a" || head === "GIF89a" ? "image/gif" : null;
}

export interface StoredMedia {
	sha256: string;
	url: string;
}

export class MediaError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "MediaError";
	}
}

/** Store picture bytes (once per content hash); returns where they are served. */
export async function storeImage(bytes: Uint8Array): Promise<StoredMedia> {
	if (bytes.length === 0 || bytes.length > UPDATES_MEDIA_MAX_BYTES) {
		throw new MediaError(`picture of ${bytes.length} bytes`);
	}
	const type = sniffImage(bytes);
	if (!type) {
		throw new MediaError("not a PNG, JPEG, WebP or GIF picture");
	}
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const file = `${sha256}.${EXTENSIONS[type]}`;
	if (!(await storage.get(mediaKey(file)))) {
		await storage.put(mediaKey(file), bytes, { contentType: type });
	}
	return { sha256, url: `${UPDATES_MEDIA_PATH}${file}` };
}

/**
 * Our copy of a picture found in a post. `known` maps addresses already
 * re-hosted (by earlier runs or earlier posts) so they are not fetched again.
 */
export async function rehostImage(
	originalUrl: string,
	fetch: SteamFetch,
	known: Map<string, StoredMedia>,
	signal?: AbortSignal
): Promise<StoredMedia> {
	const hit = known.get(originalUrl);
	if (hit) {
		return hit;
	}
	if (!HTTPS_RE.test(originalUrl)) {
		throw new MediaError("picture address is not https");
	}
	const answer = await fetch(originalUrl, {
		accept: "image/png,image/jpeg,image/webp,image/gif",
		maxBytes: UPDATES_MEDIA_MAX_BYTES,
		signal,
	});
	const stored = await storeImage(new Uint8Array(answer.body));
	known.set(originalUrl, stored);
	return stored;
}

/** A stored picture by file name, or null. */
export async function readImage(
	file: string
): Promise<{ bytes: Uint8Array; contentType: string } | null> {
	const match = MEDIA_FILE_RE.exec(file);
	if (!match) {
		return null;
	}
	const bytes = await storage.get(mediaKey(file));
	if (!bytes) {
		return null;
	}
	const type = sniffImage(bytes);
	return type ? { bytes, contentType: type } : null;
}
