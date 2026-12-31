import { hostedCopy } from "@/lib/hosted-copy";
import { siteArt } from "@/lib/platform";

/**
 * Resized legacy art. The item and skin pictures under /assets/images are the
 * legacy site's PNG and GIF files, up to 512px and some over 300 KB each, but
 * a shop tile draws them at about 200px. /img (app/img/[...path]) serves each
 * one resized to a fixed width as WebP, cached for a year: the URL names the
 * width and ART_VERSION (the encoder settings: bump it when they change).
 * Legacy uploads on media.titan.tf (/legacy/..., battle pass banners) go the
 * same way under /img/<v>/<w>/media/legacy/..., and so do the site's own large
 * pictures that small places draw (SITE_ART) and the covers of updates
 * (UPDATE_MEDIA).
 */
export const ART_VERSION = "v1";

/**
 * The widths /img makes (item art is 512px or smaller, banners wider). 1536
 * is for map pictures alone (parseArtPath).
 */
export const ART_WIDTHS = [
	64, 128, 192, 256, 384, 512, 768, 1024, 1536,
] as const;
/** The widest copy of everything else. */
const WIDEST = 1024;
/** The widest item art. */
const ITEM_MAX = 512;

export type ArtWidth = (typeof ART_WIDTHS)[number];

const ART_ROOT = "/assets/";
const ART_PREFIX = `${ART_ROOT}images/`;
/** The same art where a post or a banner was saved with its whole address. */
const ART_WHOLE = `https://titan.tf${ART_PREFIX}`;
/** Legacy uploads (the old site's Discord media), served by media.titan.tf. */
export const MEDIA_ORIGIN = "https://media.titan.tf";
const MEDIA_PREFIX = `${MEDIA_ORIGIN}/legacy/`;
/** The source types /img converts (SVG and WebP are already small). */
export const ART_SOURCE = /\.(?:png|jpe?g|gif)$/i;
/**
 * Map pictures (#1819): WebP already, but 2560px wide, so each one held 14 MB
 * of memory in a tile of 200px.
 */
const MAPS_PREFIX = `${MEDIA_ORIGIN}/maps/`;
const MAP_SOURCE = /\.(?:png|jpe?g|webp)$/i;
/** Few widths, so the box makes few copies of each picture. */
const MAP_WIDTHS = [128, 256, 512, 1024] as const satisfies readonly ArtWidth[];
/** The width a map's picture has across a whole page (mapHeroSources). */
const MAP_WIDE = 1536;
const MAP_COPIES = [...MAP_WIDTHS, MAP_WIDE] as const;
type MapWidth = (typeof MAP_COPIES)[number];
/**
 * A player's screenshot staff made the map's thumbnail (#426). The gallery
 * keeps WebP copies 480, 960 and 1600px wide, so /img makes none.
 */
const MAP_GALLERY =
	/^(https:\/\/media\.titan\.tf\/gallery\/maps\/)1600(\/[0-9a-f]{12}\.webp)$/;
/** The gallery's copy for a picture `width` wide. */
function galleryWidth(width: MapWidth): 480 | 960 | 1600 {
	if (width <= 480) {
		return 480;
	}
	return width <= 1024 ? 960 : 1600;
}
/**
 * Pictures of apps/web/public that are drawn far smaller than they are
 * (#1459): the trading cards (512px PNG of 110 to 190 KB, stored with their
 * whole address), the stills of titan.tf's own cards (640px PNG of 124 to 246
 * KB), the seven legends' stills (1000px tall) and the pictures of
 * challenges (1280px wide, in rows of 48px).
 */
const SITE_ART =
	/^(?:https:\/\/titan\.tf)?\/((?:art\/cards\/series\d+\/[\w-]+\.png|art\/brand-cards\/[\w-]+\.png|art\/challenges\/(?:[\w-]+\/)*[\w-]+\.webp|legends\/seven\/[\w-]+\.webp))$/;
/** Are these the parts of a picture from apps/web/public (SITE_ART)? */
export const isSiteArt = (path: readonly string[]): boolean =>
	SITE_ART.test(`/${path.join("/")}`);
/**
 * A picture of the Updates (#1459): PNG files of up to 650 KB from Steam
 * posts, drawn 64 to 360px wide. Only staff add them, each under the hash of
 * its bytes. Not a GIF, which moves.
 */
const UPDATE_MEDIA =
	/^\/api\/updates\/media\/([0-9a-f]{64}\.(?:png|jpe?g|webp))$/;
/** Is this a picture titan.tf itself serves: SITE_ART or UPDATE_MEDIA? */
export const isServedHere = (path: readonly string[]): boolean =>
	isSiteArt(path) ||
	(path[0] === "updates" && UPDATE_MEDIA.test(originalUrl(path)));
/**
 * The version at the end of the address of a picture that was drawn again
 * under its old name (#4165): browsers keep the old one for up to a week.
 */
const VERSION_MARK = /\?v=\d+$/;
/**
 * A picture a player uploaded to a post, comment or ticket (#1459): up to
 * 2560px wide, in a column of 340 to 650px. Not a GIF, which moves.
 */
const UPLOAD =
	/^https:\/\/media\.titan\.tf\/(uploads\/[0-9a-f]{32}\.(?:png|jpe?g|webp))$/;
/** The one copy /img makes of an upload: anybody can add uploads. */
const UPLOAD_WIDTH = 1024 satisfies ArtWidth;
/** The pictures behind the title of a picture wall (#2617), 3200px wide. */
const WALL_TITLE =
	/^https:\/\/media\.titan\.tf\/(gallery\/(?:history|weare)\/montage\.webp)$/;
/** The one copy of them, for phones: 62 KB instead of 273. */
const WALL_TITLE_WIDTH = 1024 satisfies ArtWidth;
const QUERY_OR_HASH = /[?#]/;
/** Empty parts, dot parts (`.`, `..`, hidden files) and parts with a slash or NUL. */
const BAD_PART = /^$|^\.|[/\\\0]/;

/**
 * The /img path of `url` when /img can resize it: `images/...png` for art
 * under /assets, `media/legacy/...png` for legacy uploads on media.titan.tf,
 * `art/cards/...png` for the site's own pictures, `updates/...png` for those of
 * the Updates.
 */
export function artPath(url: string | null | undefined): string | null {
	const own = url ? SITE_ART.exec(url)?.[1] : undefined;
	if (own) {
		return own;
	}
	const update = url ? UPDATE_MEDIA.exec(url)?.[1] : undefined;
	if (update) {
		return `updates/${update}`;
	}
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

/**
 * What follows the width in the address of a copy of `url`, or null when it
 * is not resizable art. A picture of the site's own keeps its version, so a
 * picture that was drawn again gets new copies too.
 */
function copyPath(url: string | null | undefined): string | null {
	const mark = VERSION_MARK.exec(url ?? "")?.[0] ?? "";
	const plain = url?.slice(0, url.length - mark.length);
	if (mark && !(plain && SITE_ART.test(plain))) {
		return null;
	}
	const path = artPath(plain);
	return path ? `${path}.webp${mark}` : null;
}

/** `url` resized to `width` as WebP, or null when it is not resizable art. */
export function artSrc(
	url: string | null | undefined,
	width: ArtWidth
): string | null {
	const path = copyPath(url);
	return path ? `/img/${ART_VERSION}/${width}/${path}` : null;
}

/** The copy of an uploaded picture that a post shows, or null for any other. */
export function uploadSrc(url: string | null | undefined): string | null {
	const path = url ? UPLOAD.exec(url)?.[1] : undefined;
	return path
		? siteArt(`/img/${ART_VERSION}/${UPLOAD_WIDTH}/media/${path}.webp`)
		: null;
}

/** A phone's copy of the pictures behind a wall's title, or null for any other. */
export function wallTitleSrc(url: string | null | undefined): string | null {
	const path = url ? WALL_TITLE.exec(url)?.[1] : undefined;
	return path
		? siteArt(`/img/${ART_VERSION}/${WALL_TITLE_WIDTH}/media/${path}.webp`)
		: null;
}

/** A map's picture `width` wide; pictures from other places as they are. */
export function mapSrc(url: string, width: MapWidth): string {
	if (MAP_GALLERY.test(url)) {
		return url.replace(MAP_GALLERY, `$1${galleryWidth(width)}$2`);
	}
	if (
		QUERY_OR_HASH.test(url) ||
		!(url.startsWith(MAPS_PREFIX) && MAP_SOURCE.test(url))
	) {
		return url;
	}
	return `/img/${ART_VERSION}/${width}/media/${url.slice(MEDIA_ORIGIN.length + 1)}.webp`;
}

/**
 * What an <img> needs to draw a map's picture at about `px` CSS pixels. It
 * has a `srcSet`, so it goes in a <Settled> (components/site/settled.tsx).
 */
export function mapSources(
	url: string,
	px: number
): { src: string; srcSet?: string } {
	const at = (want: number) =>
		mapSrc(url, MAP_WIDTHS.find((w) => w >= want) ?? 1024);
	const src = at(px);
	return src === url
		? { src: siteArt(src) }
		: {
				src: siteArt(src),
				srcSet: `${siteArt(src)} 1x, ${siteArt(at(px * 2))} 2x`,
			};
}

/**
 * What a <picture> needs to draw a map's picture across a page (#1459): on
 * phones (`phone`, null when there are no copies) 1024 pixels, on a plain
 * screen 1536, and only a sharp screen gets the original.
 */
export function mapHeroSources(url: string): {
	phone: string | null;
	src: string;
	srcSet?: string;
} {
	const phone = mapSrc(url, 1024);
	if (phone === url) {
		return { phone: null, src: siteArt(url) };
	}
	const wide = siteArt(mapSrc(url, MAP_WIDE));
	return {
		phone: siteArt(phone),
		src: wide,
		srcSet: wide === url ? undefined : `${wide} 1x, ${url} 2x`,
	};
}

/**
 * The smallest copy of a banner that has `px` pixels across (#1459): of a
 * picture of our own from /img, of one on imgur or Unsplash from that site
 * itself (/img takes no other hosts). The banner as it is when it is
 * needed wider than the copies are, and from every other place. Events and
 * posts draw banners as a CSS background, which has no `srcSet`, so give `px`
 * for a sharp screen: twice the CSS pixels. No banner is "".
 */
export function bannerSrc(url: string | null | undefined, px: number): string {
	if (!url) {
		return "";
	}
	const hosted = hostedCopy(url, px);
	if (hosted) {
		return hosted;
	}
	const own = px <= WIDEST ? ownBannerSrc(url, px) : null;
	if (own) {
		return own;
	}
	const width = MAP_COPIES.find((w) => w >= px);
	const small = width ? mapSrc(url, width) : url;
	return small === url ? url : siteArt(small);
}

/** The copy /img makes of a banner of our own that is no map's picture, or null. */
function ownBannerSrc(banner: string, px: number): string | null {
	const url = banner.startsWith(ART_WHOLE)
		? banner.slice(ART_WHOLE.length - ART_PREFIX.length)
		: banner;
	const upload = uploadSrc(url);
	if (upload) {
		return upload;
	}
	// A GIF may move, and its copy is often larger than it is. Item art has
	// copies already (itemThumbSrc).
	if (url.toLowerCase().endsWith(".gif") || itemThumbSrc(url)) {
		return null;
	}
	const small = artSrc(url, artWidthFor(px, WIDEST));
	return small ? siteArt(small) : null;
}

/**
 * Item art is also pre-built as WebP, 256px under /assets/images/items-256 and
 * up to 512px (never enlarged) under items-512 (#1459): same path, .webp for
 * .png/.jpg/.jpeg, cached a year. So the box resizes none of it but the few
 * GIFs, which have no copies. New art needs its two copies uploaded with it;
 * without them ItemImg falls back to the original (itemPictureSrc).
 */
const ITEMS_PREFIX = `${ART_PREFIX}items/`;
const THUMB_PREFIX = `${ART_PREFIX}items-256/`;
const TILE_PREFIX = `${ART_PREFIX}items-512/`;
const THUMB_SOURCE = /\.(?:png|jpe?g)$/i;
/**
 * The painted shop pictures (public/art/items, 512px WebP of 25-95 KB) have
 * 256px copies of 9-29 KB in public/art/items-256 for tiles (titan#475).
 * scripts/item-art writes both; art-thumbs.test.ts fails when a picture has
 * no copy, so one added by hand needs its copy too.
 */
const PAINTED_PREFIX = "/art/items/";
export const PAINTED_THUMB_PREFIX = "/art/items-256/";
const PAINTED_SOURCE = /^[\w-]+\.webp$/;
/** Drawn at up to this many CSS pixels, item art uses the 256px thumb. */
export const THUMB_MAX_CSS = 160;
/** Up to this many it uses the 512px copy (#1459), and above it the original. */
const TILE_MAX_CSS = 256;

/** The pre-built 256px WebP of item art at `url`, or null when there is none. */
export function itemThumbSrc(url: string | null | undefined): string | null {
	if (!url || QUERY_OR_HASH.test(url)) {
		return null;
	}
	if (url.startsWith(PAINTED_PREFIX)) {
		const file = url.slice(PAINTED_PREFIX.length);
		return PAINTED_SOURCE.test(file) ? `${PAINTED_THUMB_PREFIX}${file}` : null;
	}
	if (!(url.startsWith(ITEMS_PREFIX) && THUMB_SOURCE.test(url))) {
		return null;
	}
	return `${THUMB_PREFIX}${url.slice(ITEMS_PREFIX.length).replace(THUMB_SOURCE, ".webp")}`;
}

/**
 * The pre-built copy of item art drawn over THUMB_MAX_CSS wide, by its thumb:
 * the 512px WebP. Null for a painted picture, which is one itself.
 */
const tileOf = (thumb: string): string | null =>
	thumb.startsWith(THUMB_PREFIX)
		? `${TILE_PREFIX}${thumb.slice(THUMB_PREFIX.length)}`
		: null;

/** The smallest width that covers `px` device pixels (`max` at most). */
export function artWidthFor(px: number, max: ArtWidth = ITEM_MAX): ArtWidth {
	return ART_WIDTHS.find((w) => w >= px && w <= max) ?? max;
}

/** The conditions of a `sizes` ("(min-width: 640px)"), and its fixed lengths. */
const SIZES_WHEN = /\([^)]*\)/g;
const SIZES_LENGTH = /([\d.]+)(px|rem)/g;
/** For a `sizes` that names only shares of the screen. */
const TILE_PX = 256;
/** Screens have one to three pixels per CSS pixel; this looks sharp on them. */
const SHARP = 1.5;

/** The widest fixed length `sizes` names, in CSS pixels. */
export function widestOf(sizes: string): number {
	const lengths = [...sizes.replace(SIZES_WHEN, "").matchAll(SIZES_LENGTH)].map(
		([, n, unit]) => Number(n) * (unit === "rem" ? 16 : 1)
	);
	return lengths.length > 0 ? Math.max(...lengths) : TILE_PX;
}

/**
 * The `src` for drawing `url` at `size` CSS pixels, or as wide as `sizes`
 * says. Without `sizes` it allows twice `size`: `size` was only ever the
 * <img> width and height, and many tiles stretch the art past it. Null when
 * `url` is not resizable art. Item art uses its pre-built copies instead: the
 * thumb in a grid (`sizes`) or up to THUMB_MAX_CSS, then the 512px one.
 *
 * One picture for every screen and no `srcSet`: pages have dozens of these,
 * and Chrome never lets go of an <img> that took its picture from a `srcSet`
 * when React made it and then did not put it on the page (#1819).
 */
export function artSources(
	url: string | null | undefined,
	size: number,
	sizes?: string
): { src: string } | null {
	const thumb = itemThumbSrc(url);
	if (thumb) {
		// A tile in a grid (it has `sizes`) gets the thumb at any width: pages
		// have dozens of them. Bigger views (dialogs, item pages) the original.
		if (sizes || size <= THUMB_MAX_CSS) {
			return { src: thumb };
		}
		const tile = size <= TILE_MAX_CSS ? tileOf(thumb) : null;
		return tile ? { src: tile } : null;
	}
	const path = copyPath(url);
	if (!path) {
		return null;
	}
	const px = sizes ? widestOf(sizes) * SHARP : size * 2;
	return { src: `/img/${ART_VERSION}/${artWidthFor(px)}/${path}` };
}

/**
 * The file an item's picture loads after `failures` of its files did not: its
 * copy (artSources), then the original, then none (the default picture shows).
 */
export function itemPictureSrc(
	url: string,
	failures: number,
	size: number,
	sizes?: string
): string | null {
	const copy = artSources(url, size, sizes)?.src;
	return (copy ? [copy, url] : [url])[failures] ?? null;
}

export interface ArtRequest {
	/** Path under the asset root, e.g. images/items/hats/foo.png. */
	path: string[];
	width: ArtWidth;
}

/** The width of an upload's or a wall title's one copy, or null for any other. */
function onlyWidth(source: readonly string[]): ArtWidth | null {
	const url = originalUrl(source);
	if (UPLOAD.test(url)) {
		return UPLOAD_WIDTH;
	}
	return WALL_TITLE.test(url) ? WALL_TITLE_WIDTH : null;
}

/**
 * The art an /img path names (`v1/<width>/images/.../<file>.png.webp`,
 * `v1/<width>/media/legacy/...`, `v1/<width>/media/maps/...`, a player's
 * upload, a picture of the site's own or one of the Updates), or null when it
 * is not one: other versions and widths, other folders, other types, and
 * empty, dot or slash parts all refuse.
 */
export function parseArtPath(parts: readonly string[]): ArtRequest | null {
	const [version, w, ...path] = parts;
	const width = ART_WIDTHS.find((x) => String(x) === w);
	const last = path.at(-1);
	const maps = path[0] === "media" && path[1] === "maps";
	const legacy = path[0] === "media" && path[1] === "legacy";
	if (
		version !== ART_VERSION ||
		!width ||
		path.length < (path[0] === "media" ? 3 : 2) ||
		!last?.endsWith(".webp") ||
		path.some((p) => BAD_PART.test(p))
	) {
		return null;
	}
	const file = last.slice(0, -".webp".length);
	const source = [...path.slice(0, -1), file];
	if (width > (maps ? MAP_WIDE : WIDEST)) {
		return null;
	}
	if (isServedHere(source)) {
		return { path: source, width };
	}
	if (path[1] === "uploads" || path[1] === "gallery") {
		return width === onlyWidth(source) ? { path: source, width } : null;
	}
	if (!(path[0] === "images" || legacy || maps)) {
		return null;
	}
	if (!(maps ? MAP_SOURCE : ART_SOURCE).test(file) || BAD_PART.test(file)) {
		return null;
	}
	return { path: source, width };
}

export const encodePath = (path: readonly string[]) =>
	path.map(encodeURIComponent).join("/");

/** The original's URL (the fallback when resizing fails). */
export function originalUrl(path: readonly string[]): string {
	if (path[0] === "media") {
		return `${MEDIA_ORIGIN}/${encodePath(path.slice(1))}`;
	}
	if (path[0] === "updates") {
		return `/api/updates/media/${encodePath(path.slice(1))}`;
	}
	return isSiteArt(path)
		? `/${encodePath(path)}`
		: `/assets/${encodePath(path)}`;
}
