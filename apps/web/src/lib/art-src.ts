/**
 * Resized legacy art. The item and skin pictures under /assets/images are the
 * legacy site's PNG and GIF files, up to 512px and some over 300 KB each, but
 * a shop tile draws them at about 200px. /img (app/img/[...path]) serves each
 * one resized to a fixed width as WebP, cached for a year: the URL names the
 * width and ART_VERSION (the encoder settings: bump it when they change).
 * Legacy uploads on media.titan.tf (/legacy/..., battle pass banners) go the
 * same way under /img/<v>/<w>/media/legacy/....
 */
export const ART_VERSION = "v1";

/** The widths /img makes (item art is 512px or smaller, banners wider). */
export const ART_WIDTHS = [64, 128, 192, 256, 384, 512, 768, 1024] as const;
/** The widest item art: a srcset of item art stops here. */
const ITEM_MAX = 512;

export type ArtWidth = (typeof ART_WIDTHS)[number];

const ART_ROOT = "/assets/";
const ART_PREFIX = `${ART_ROOT}images/`;
/** Legacy uploads (the old site's Discord media), served by media.titan.tf. */
export const MEDIA_ORIGIN = "https://media.titan.tf";
const MEDIA_PREFIX = `${MEDIA_ORIGIN}/legacy/`;
/** The source types /img converts (SVG and WebP are already small). */
export const ART_SOURCE = /\.(?:png|jpe?g|gif)$/i;
const QUERY_OR_HASH = /[?#]/;
/** Empty parts, dot parts (`.`, `..`, hidden files) and parts with a slash or NUL. */
const BAD_PART = /^$|^\.|[/\\\0]/;

/**
 * The /img path of `url` when /img can resize it: `images/...png` for art
 * under /assets, `media/legacy/...png` for legacy uploads on media.titan.tf.
 */
export function artPath(url: string | null | undefined): string | null {
	if (!url || QUERY_OR_HASH.test(url) || !ART_SOURCE.test(url)) {
		return null;
	}
	if (url.startsWith(ART_PREFIX)) {
		return url.slice(ART_ROOT.length);
	}
	if (url.startsWith(MEDIA_PREFIX)) {
		return `media/${url.slice(MEDIA_ORIGIN.length + 1)}`;
	}
	return null;
}

/** `url` resized to `width` as WebP, or null when it is not resizable art. */
export function artSrc(
	url: string | null | undefined,
	width: ArtWidth
): string | null {
	const path = artPath(url);
	return path ? `/img/${ART_VERSION}/${width}/${path}.webp` : null;
}

/**
 * Item art is also pre-built as 256px WebP under /assets/images/items-256
 * (Infra, 13 Dec 2026: same path, .webp for .png/.jpg/.jpeg, cached a year at
 * the edge), so the box never resizes item art. GIFs keep their original.
 * New art needs the set rebuilt; until then ItemImg falls back to the original.
 */
const ITEMS_PREFIX = `${ART_PREFIX}items/`;
const THUMB_PREFIX = `${ART_PREFIX}items-256/`;
const THUMB_SOURCE = /\.(?:png|jpe?g)$/i;
/** Drawn at up to this many CSS pixels, item art uses the 256px thumb. */
export const THUMB_MAX_CSS = 160;

/** The pre-built 256px WebP of item art at `url`, or null when there is none. */
export function itemThumbSrc(url: string | null | undefined): string | null {
	if (
		!url?.startsWith(ITEMS_PREFIX) ||
		QUERY_OR_HASH.test(url) ||
		!THUMB_SOURCE.test(url)
	) {
		return null;
	}
	return `${THUMB_PREFIX}${url.slice(ITEMS_PREFIX.length).replace(THUMB_SOURCE, ".webp")}`;
}

/** The smallest width that covers `px` device pixels (`max` at most). */
export function artWidthFor(px: number, max: ArtWidth = ITEM_MAX): ArtWidth {
	return ART_WIDTHS.find((w) => w >= px && w <= max) ?? max;
}

/**
 * `src`, `srcSet` and `sizes` for drawing `url` at `size` CSS pixels, or as
 * `sizes` says. Without `sizes` it allows twice `size`: `size` was only ever
 * the <img> width and height, and many tiles stretch the art past it. The
 * browser picks the width for the screen's pixel ratio. Null when `url` is
 * not resizable art. Item art uses its pre-built thumb instead (itemThumbSrc).
 */
export function artSources(
	url: string | null | undefined,
	size: number,
	sizes?: string
): { src: string; srcSet?: string; sizes?: string } | null {
	const thumb = itemThumbSrc(url);
	if (thumb) {
		// Tiles get the thumb; bigger views (dialogs, item pages) the original.
		return sizes || size <= THUMB_MAX_CSS ? { src: thumb } : null;
	}
	const path = artPath(url);
	if (!path) {
		return null;
	}
	const at = (w: ArtWidth) => `/img/${ART_VERSION}/${w}/${path}.webp`;
	const from = sizes ? ART_WIDTHS[0] : artWidthFor(size);
	return {
		sizes: sizes ?? `${size * 2}px`,
		src: at(artWidthFor(size * 2)),
		srcSet: ART_WIDTHS.filter((w) => w >= from && w <= ITEM_MAX)
			.map((w) => `${at(w)} ${w}w`)
			.join(", "),
	};
}

export interface ArtRequest {
	/** Path under the asset root, e.g. images/items/hats/foo.png. */
	path: string[];
	width: ArtWidth;
}

/**
 * The art an /img path names (`v1/<width>/images/.../<file>.png.webp`, or
 * `v1/<width>/media/legacy/...`), or null when it is not one: other versions
 * and widths, other folders, other types, and empty, dot or slash parts all
 * refuse.
 */
export function parseArtPath(parts: readonly string[]): ArtRequest | null {
	const [version, w, ...path] = parts;
	const width = ART_WIDTHS.find((x) => String(x) === w);
	const last = path.at(-1);
	if (
		version !== ART_VERSION ||
		!width ||
		!(path[0] === "images" || (path[0] === "media" && path[1] === "legacy")) ||
		path.length < (path[0] === "media" ? 3 : 2) ||
		!last?.endsWith(".webp") ||
		path.some((p) => BAD_PART.test(p))
	) {
		return null;
	}
	const file = last.slice(0, -".webp".length);
	if (!ART_SOURCE.test(file) || BAD_PART.test(file)) {
		return null;
	}
	return { path: [...path.slice(0, -1), file], width };
}

export const encodePath = (path: readonly string[]) =>
	path.map(encodeURIComponent).join("/");

/** The original's URL (the fallback when resizing fails). */
export const originalUrl = (path: readonly string[]) =>
	path[0] === "media"
		? `${MEDIA_ORIGIN}/${encodePath(path.slice(1))}`
		: `/assets/${encodePath(path)}`;
