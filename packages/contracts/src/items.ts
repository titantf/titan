// Item presentation helpers shared by the server, web and native clients.
// Mirrors legacy ItemImage(): every API returns the resolved URL, and clients
// may call this again safely (it is idempotent on its own output).

/**
 * Fallback image for items without one. The legacy folder has both
 * `unknown.gif` (a 2.5 MB 480x480 animation) and `unknown.png` (610 B,
 * 128x128); tiles show it at 96-128 px, so the PNG is the one to serve.
 */
export const ITEM_IMAGE_UNKNOWN = "/assets/images/items/unknown.png";
/** Image for the "random from favourites" loadout entry (legacy 'random'). */
export const ITEM_IMAGE_RANDOM = "/assets/images/items/random.png";

const ABSOLUTE_HTTP_RE = /^https?:\/\//iu;
const LEADING_SLASHES_RE = /^\/+/u;
const ASSETS_PREFIX = "assets/";

/**
 * Legacy asset path → site URL.
 * - empty → unknown.png, `random` → random.png
 * - `http(s)://…` is kept as-is
 * - anything else is served from `/assets/` (leading slashes stripped, so a
 *   protocol-relative `//host/x` can never escape the asset origin)
 * - an already-resolved `/assets/…` URL is returned unchanged
 */
export function itemImageUrl(image: string | null | undefined): string {
	if (!image) {
		return ITEM_IMAGE_UNKNOWN;
	}
	if (image === "random") {
		return ITEM_IMAGE_RANDOM;
	}
	if (ABSOLUTE_HTTP_RE.test(image)) {
		return image;
	}
	const path = image.replace(LEADING_SLASHES_RE, "");
	if (!path) {
		return ITEM_IMAGE_UNKNOWN;
	}
	return path.startsWith(ASSETS_PREFIX)
		? `/${path}`
		: `/${ASSETS_PREFIX}${path}`;
}

/**
 * Item rarities in ascending order (legacy `item_quality`). The one list of
 * qualities: every other list (server, web, game contract, plugin colour
 * tables, docs) is pinned to it by apps/server/src/quality-lists.test.ts.
 * Holy, Divine and Grand are the crafted rarities of Chemistry Sets; they sit
 * just below Sacred, the fourth and highest crafted rarity.
 */
export const ITEM_QUALITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
	"Holy",
	"Divine",
	"Grand",
	"Sacred",
	"Exotic",
	"Corrupted",
	"Lost",
	"Titanium",
] as const;
export type ItemQuality = (typeof ITEM_QUALITIES)[number];

/**
 * Rarities a Chemistry Set crafts, least to most rare. A crafted copy is a
 * rarity variant of its base item (`parentId`). Sacred also exists as an
 * ordinary quality of standalone items; a Sacred variant is the same rarity
 * however it was made.
 */
export const CRAFTED_QUALITIES = ["Holy", "Divine", "Grand", "Sacred"] as const;
export type CraftedQuality = (typeof CRAFTED_QUALITIES)[number];

/** Qualities that only exist as crafted variants (never sold, never dropped). */
export const CRAFTED_ONLY_QUALITIES = ["Holy", "Divine", "Grand"] as const;

/** Staff-granted variant quality (titanium.php): never sold, never dropped. */
export const STAFF_QUALITIES = ["Titanium"] as const;

/** Qualities no drop pool or shop listing may ever hold (by quality alone). */
export const NEVER_DROPPED_QUALITIES = [
	...STAFF_QUALITIES,
	...CRAFTED_ONLY_QUALITIES,
] as const;

/** Rarity colours, keyed by quality (legacy GetRarityRGB() for the old ones). */
export const QUALITY_RGB: Record<ItemQuality, string> = {
	Common: "rgb(126 126 126)",
	Corrupted: "rgb(122 21 21)",
	Divine: "rgb(108 112 232)",
	Epic: "rgb(172 0 230)",
	Exotic: "rgb(146 27 84)",
	Grand: "rgb(230 110 50)",
	Holy: "rgb(26 166 145)",
	Legendary: "rgb(219 158 28)",
	Lost: "rgb(11 178 212)",
	Mythic: "rgb(255 215 0)",
	Rare: "rgb(0 142 193)",
	Sacred: "rgb(200 135 236)",
	Titanium: "rgb(235 75 75)",
	Uncommon: "rgb(0 170 76)",
};

const RGB_PARTS = /\d+/gu;

/** "rgb(26 166 145)" → "1AA691" (SourcePawn colour tables, chat colour codes). */
export function qualityHex(quality: ItemQuality): string {
	return (QUALITY_RGB[quality].match(RGB_PARTS) ?? [])
		.map((n) => Number(n).toString(16).padStart(2, "0"))
		.join("")
		.toUpperCase();
}

/** Whether a quality is one of the Chemistry Set rarities. */
export const isCraftedQuality = (
	quality: string | null | undefined
): quality is CraftedQuality =>
	(CRAFTED_QUALITIES as readonly string[]).includes(quality ?? "");

const QUALITY_BY_LOWER = new Map<string, ItemQuality>(
	ITEM_QUALITIES.map((q) => [q.toLowerCase(), q])
);

/** Canonical quality name (case-insensitive), or null when unknown. */
export const normalizeQuality = (
	quality: string | null | undefined
): ItemQuality | null =>
	QUALITY_BY_LOWER.get((quality ?? "").toLowerCase()) ?? null;

/** Rarity colour for any quality string (unknown → Common grey). */
export const qualityColor = (quality: string | null | undefined): string =>
	QUALITY_RGB[normalizeQuality(quality) ?? "Common"];
