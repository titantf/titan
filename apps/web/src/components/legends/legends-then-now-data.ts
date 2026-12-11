/**
 * Titan 2 to Titan 3 on the Return of the Legends page: the old site next to
 * the new one, page by page, then what is brand new. The old titan.tf is
 * still up, so every "then" picture is the real old page and every "now"
 * picture the real new one (public/legends/then-now, captured 11 Dec 2026).
 *
 * Only features that answer on the site today are here (Shared doc
 * "Titan 2 vs Titan 3", Live rows). Something built but switched off stays
 * out until it is on.
 */

export interface ThenNowPair {
	/** The new page, for the link under the picture. */
	href: string;
	/** public/legends/then-now/{old,new}-<id>.webp */
	id: string;
	label: string;
	/** What changed, in one line. */
	note: string;
}

export const THEN_NOW: readonly ThenNowPair[] = [
	{
		href: "/",
		id: "home",
		label: "Front page",
		note: "Still hang out, still have fun. Now it counts every player who ever signed up.",
	},
	{
		href: "/shop",
		id: "shop",
		label: "Shop",
		note: "Rebuilt, with every item's own art and a cart.",
	},
	{
		href: "/market",
		id: "market",
		label: "Market",
		note: "The Black Market is now the Marketplace, with buy orders and a price chart.",
	},
	{
		href: "/leaderboards",
		id: "leaderboards",
		label: "Leaderboards",
		note: "Rebuilt, with a board for every region.",
	},
	{
		href: "/battlepass",
		id: "battlepass",
		label: "Battle pass",
		note: "Rebuilt. Tour of Destruction and Killing Camp are still up there.",
	},
	{
		href: "/worldmap",
		id: "worldmap",
		label: "World map",
		note: "The flat map is now a globe of where our players are.",
	},
];

/** TF2 item qualities, used for the colour of each feature's name. */
export type Quality =
	| "genuine"
	| "self-made"
	| "strange"
	| "unique"
	| "unusual"
	| "vintage";

export interface BrandNew {
	href: string;
	/** public/legends/then-now/new-<id>.webp */
	id: string;
	/** The grey type line under the name, like "Level 3 Cosmetic Shop". */
	kind: string;
	line: string;
	name: string;
	quality: Quality;
}

export const BRAND_NEW: readonly BrandNew[] = [
	{
		href: "/wardrobe",
		id: "wardrobe",
		kind: "Cosmetic Shop",
		line: "Stances, taunts, animated avatars and unusual effects, paid for in hours played.",
		name: "The Wardrobe",
		quality: "unusual",
	},
	{
		href: "/arcade/climb",
		id: "climb",
		kind: "Daily Tower",
		line: "A new tower every day, the same one for everybody.",
		name: "The Climb",
		quality: "unique",
	},
	{
		href: "/arcade/farm",
		id: "farm",
		kind: "Arcade Plot",
		line: "A plot of your own in the arcade.",
		name: "Titan Farm",
		quality: "genuine",
	},
	{
		href: "/workshop",
		id: "workshop",
		kind: "Item Maker",
		line: "Design name tags, dyes, chat lines and sounds.",
		name: "Workshop",
		quality: "self-made",
	},
	{
		href: "/contracts",
		id: "contracts",
		kind: "Mission Log",
		line: "Your contracts on the web. They used to live only in game.",
		name: "Contracts",
		quality: "strange",
	},
	{
		href: "/titles",
		id: "titles",
		kind: "Daily Honour",
		line: "A title of the day, and one owner per region every week.",
		name: "Titles",
		quality: "strange",
	},
	{
		href: "/sfm",
		id: "sfm",
		kind: "Poster Maker",
		line: "Make a poster, a GIF or a clip.",
		name: "Easy SFM",
		quality: "self-made",
	},
	{
		href: "/maps",
		id: "maps",
		kind: "Map Archive",
		line: "Every map, with a page of its own.",
		name: "Maps",
		quality: "vintage",
	},
];

/**
 * Under the hood, Titan 2 next to Titan 3, shown as the counters on a
 * Strange item. Rounded counts from the two code bases.
 */
export const REBUILD: readonly { label: string; value: string }[] = [
	{ label: "PHP files rebuilt in TypeScript", value: "410" },
	{ label: "Test files (Titan 2 had none)", value: "965" },
	{ label: "Public API endpoints documented", value: "800" },
];
