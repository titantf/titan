/**
 * The look of the share cards: titan.tf's dark theme (the dark tokens of
 * packages/ui/src/styles/globals.css as sRGB hex, since satori reads no
 * oklch) and the brand kit (public/brand/kit/README.txt). The same values as
 * the Discord bot's image cards (apps/discord-bot/src/cards/theme.ts).
 */

/** Every share card is 1200x630 (Open Graph and X large summary cards). */
export const OG_SIZE = { height: 630, width: 1200 } as const;
export const OG_CONTENT_TYPE = "image/png";
/** Seconds a card's API reads are reused (load.ts). */
export const OG_REVALIDATE = 3600;

const WEEK = 7 * 24 * 3600;
/** Up to this `sMaxAge` a card shows what can end or be hidden at any moment. */
const LIVE = 600;

/**
 * Cache-Control of a card: browsers keep it 5 minutes, Cloudflare and other
 * shared caches `sMaxAge` seconds, and serve a stale copy for a week while
 * they fetch a new one. A live card (server players, a list its player can
 * make private) is served stale for a minute at most: a week later nobody may
 * get the old picture first.
 */
export const cardCacheControl = (sMaxAge: number): string =>
	`public, max-age=300, s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge > LIVE ? WEEK : 60}`;

/** Shared-cache seconds per card: how fast what it shows changes. */
export const CARD_CACHE = {
	battlepass: 6 * 3600,
	calendar: 3600,
	/** A catalogue or market item: its price and how many are for sale. */
	catalogue: 3600,
	/** Open until it is flipped, then it shows the winner. */
	coinflip: 120,
	/** A banner (lib/og/cover.ts): it changes only when the post is edited. */
	cover: 6 * 3600,
	/** A docs page: it changes only with a deploy. */
	docs: 24 * 3600,
	/** A farm in the farm world: what grows in its beds. */
	farm: 1800,
	giveaway: 600,
	guild: 3600,
	/** Inventory and collection books: a player can make them private too. */
	inventory: 600,
	item: 24 * 3600,
	/** A shared TF2 loadout: its player can change it or stop sharing it. */
	loadout: 600,
	/** Its player can make it private at any moment (#4987). */
	wishlist: 600,
	map: 6 * 3600,
	/** A mission's records: its fastest time. */
	mission: 3600,
	/** An activity post or a reply: its likes and replies. */
	post: 1800,
	profile: 6 * 3600,
	/** A section card (lib/og/sections.ts): it changes only with a deploy. */
	section: 24 * 3600,
	server: 600,
	thread: 3600,
	/** A trade post. */
	trade: 1800,
	vote: 900,
	workshop: 3600,
} as const;

/** A card that failed to draw: the default card, cached briefly so the next request tries again. */
export const FAILED_CARD_CACHE = "public, max-age=60, s-maxage=300";

export const COLORS = {
	/** --background (dark): the page. */
	background: "#000000",
	/** Titan blue, --brand. */
	brand: "#4bdeff",
	/** Ink, --brand-foreground: text on Titan blue. */
	brandInk: "#111921",
	/** Titan blue, deeper: the bottom of the blue slab (public/og/titan.png). */
	brandDeep: "#27c6ee",
	/** Titan blue, lighter: the top-left light on the blue slab. */
	brandLight: "#8fecff",
	/** --foreground (dark). */
	foreground: "#eff4f9",
	/** Players online: the live dot and fill bar. */
	live: "#22c55e",
	/** --muted-foreground (dark). */
	mutedForeground: "#9ba6b1",
	/** Track of the player fill bar. */
	track: "#1c2023",
} as const;

/**
 * The page behind the text: a dark slate in the top left fading to black,
 * as CSS `linear-gradient(120deg, ...)` stops. The picture panel's slant
 * repeats it in SVG (frame.tsx), so the cut shows no seam.
 */
export const PAGE_GRADIENT = {
	angle: 120,
	stops: [
		["0%", "#10181d"],
		["46%", "#05080a"],
		["100%", "#000000"],
	],
} as const;

/** Font family names as registered with ImageResponse (fonts.ts). */
export const FONT = {
	/** Mona Sans, extra bold, wide: titles, the wordmark, big figures. */
	display: "Mona Sans",
	/** Hanken Grotesk: body text and names. */
	text: "Hanken Grotesk",
} as const;

/** The wordmark as the brand kit sets it (uppercase, wide). */
export const WORDMARK = "titan.tf";

const RGB = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i;
const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** The red, green and blue of `color`; Titan blue when it is neither form. */
export function channels(color: string): number[] {
	const rgb = RGB.exec(color.trim());
	if (rgb) {
		return [rgb[1], rgb[2], rgb[3]].map(Number);
	}
	const hex = HEX.exec(color.trim());
	if (hex) {
		return [hex[1], hex[2], hex[3]].map((h) => Number.parseInt(h ?? "", 16));
	}
	return [75, 222, 255];
}

/**
 * `color` ("rgb(172 0 230)", "rgb(1, 2, 3)" or "#aabbcc") at `alpha`, in the
 * comma form satori reads; Titan blue when `color` is neither.
 */
export function withAlpha(color: string, alpha: number): string {
	const [r, g, b] = channels(color);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
