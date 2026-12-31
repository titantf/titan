// Copies that other sites make of their own pictures (#1459), for bannerSrc
// (art-src.ts): /img takes no other hosts.

/** A picture on imgur, by its id; other addresses there (a GIF, an album) stay. */
const IMGUR =
	/^https:\/\/i\.imgur\.com\/([A-Za-z0-9]{5}|[A-Za-z0-9]{7})\.(?:jpe?g|png)$/;
/**
 * The copies imgur makes itself, as WebP: the width it sends and the
 * `maxwidth` that asks for it. It only sends these steps, never wider than
 * the picture is.
 */
const IMGUR_COPIES = [
	{ ask: 160, width: 145 },
	{ ask: 320, width: 320 },
	{ ask: 640, width: 640 },
	{ ask: 760, width: 760 },
	{ ask: 1200, width: 1125 },
	{ ask: 1280, width: 1280 },
] as const;

/** Unsplash resizes its pictures itself: `w` is the width it sends. */
const UNSPLASH = "https://images.unsplash.com/photo-";
const UNSPLASH_WIDTH = /([?&]w=)(\d+)(?=&|$)/;
/** Asked for a height too, or cut from a place in the picture. */
const UNSPLASH_CUT = /[?&](?:h|rect|ar)=/;

/** The picture of Unsplash at `url`, `px` wide; as it is when it is no wider. */
function unsplashSrc(url: string, px: number): string {
	if (url.includes("#") || UNSPLASH_CUT.test(url)) {
		return url;
	}
	const asked = UNSPLASH_WIDTH.exec(url)?.[2];
	if (asked) {
		return Number(asked) > px
			? url.replace(UNSPLASH_WIDTH, (_all, key: string) => `${key}${px}`)
			: url;
	}
	return `${url}${url.includes("?") ? "&" : "?"}w=${px}`;
}

/**
 * The smallest copy imgur or Unsplash sends of its picture `url` with `px`
 * pixels across; the picture as it is when no copy is that wide. Null for a
 * picture of any other place.
 */
export function hostedCopy(url: string, px: number): string | null {
	const imgur = IMGUR.exec(url)?.[1];
	if (imgur) {
		const copy = IMGUR_COPIES.find((c) => c.width >= px);
		return copy
			? `https://i.imgur.com/${imgur}_d.webp?maxwidth=${copy.ask}&fidelity=grand`
			: url;
	}
	return url.startsWith(UNSPLASH) ? unsplashSrc(url, px) : null;
}
