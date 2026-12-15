// Where a gallery picture's files live on R2 (bucket titan-media, served at
// https://media.titan.tf) and how its key is made. Pure: no database, no
// network. Submissions (./submissions*) write the same layout.
import { createHash } from "node:crypto";

import {
	GALLERY_KEY_RE,
	GALLERY_ORIGINAL_EXTS,
	type GalleryOriginalExt,
	type GallerySetId,
	type GalleryWidth,
	GALLERY_WIDTHS as WIDTHS,
} from "@hype/contracts/gallery";

/** Stored widths of every picture (WebP), as `imageSrc()` on the web reads them. */
export const GALLERY_WIDTHS = WIDTHS;

const LEADING_DOT = /^\./;

/** Public address of the bucket's `gallery/` folder. */
export const GALLERY_MEDIA_BASE = "https://media.titan.tf/gallery";

/** Cache-Control of every stored file: a key never gets other bytes. */
export const GALLERY_CACHE_CONTROL = "public, max-age=31536000, immutable";

/**
 * The key of a picture: the first 12 hex digits of the MD5 of its original
 * bytes. The archive import used this, so the same file always gets the same
 * key and a picture sent in twice is found as a duplicate.
 */
export function galleryKeyOf(bytes: Uint8Array | ArrayBuffer): string {
	return createHash("md5")
		.update(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes)
		.digest("hex")
		.slice(0, 12);
}

export const isGalleryKey = (key: string): boolean => GALLERY_KEY_RE.test(key);

/** "JPEG" → "jpeg"; null for a type the gallery does not keep. */
export function galleryExtOf(ext: string): GalleryOriginalExt | null {
	const lower = ext.toLowerCase().replace(LEADING_DOT, "");
	return (GALLERY_ORIGINAL_EXTS as readonly string[]).includes(lower)
		? (lower as GalleryOriginalExt)
		: null;
}

export interface GalleryObjectKeys {
	/** Every object of the picture: the widths, then the original. */
	all: string[];
	/** `gallery/<set>/orig/<key>.<ext>`: the file as it was uploaded. */
	original: string;
	/** `gallery/<set>/<width>/<key>.webp` per stored width. */
	widths: Record<GalleryWidth, string>;
}

/**
 * The R2 object names of one picture. Throws on a bad key or file type, so
 * a caller can never write outside `gallery/<set>/`.
 */
export function galleryObjectKeys(
	set: GallerySetId,
	key: string,
	ext: string
): GalleryObjectKeys {
	if (!isGalleryKey(key)) {
		throw new Error(`Bad gallery key "${key}"`);
	}
	const type = galleryExtOf(ext);
	if (!type) {
		throw new Error(`Bad gallery file type "${ext}"`);
	}
	const widths = Object.fromEntries(
		GALLERY_WIDTHS.map((width) => [
			width,
			`gallery/${set}/${width}/${key}.webp`,
		])
	) as Record<GalleryWidth, string>;
	const original = `gallery/${set}/orig/${key}.${type}`;
	return { all: [...Object.values(widths), original], original, widths };
}

/** R2 object name of a set's manifest (the archive import reads it). */
export const galleryManifestKey = (set: GallerySetId): string =>
	`gallery/${set}/manifest.json`;
