/**
 * Titan 2 to Titan 3 on the Return of the Legends page: the old site next to
 * the new one, page by page, then what is brand new. The old titan.tf is
 * still up, so every "then" picture is the real old page and every "now"
 * picture the real new one (public/legends/then-now, captured 11 and 12
 * Dec 2026).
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
		note: "The Black Market is now the Market, with buy orders and a price chart.",
	},
	{
		href: "/leaderboards/career",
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
	{
		href: "/forum",
		id: "forum",
		label: "Forum",
		note: "Every old thread carried over, now part of the site.",
	},
	{
		href: "/stats",
		id: "stats",
		label: "Statistics",
		note: "Community, server and player stats, refreshed every day at 00:14 UTC.",
	},
	{
		href: "/plus",
		id: "plus",
		label: "Titan Plus",
		note: "Pay by card instead of PayPal, with a monthly goal that keeps the servers running.",
	},
];

export interface BrandNew {
	href: string;
	/** public/legends/then-now/new-<id>.webp */
	id: string;
	line: string;
	name: string;
}

/**
 * New pages, each its picture, its name and one plain line. The Wardrobe is
 * not here: its looks are the Shop's, worn from the Loadout (chapter II).
 */
export const BRAND_NEW: readonly BrandNew[] = [
	{
		href: "/downloads",
		id: "launcher",
		line: "Installs Titan's content, lists the servers and launches TF2.",
		name: "Titan Launcher",
	},
	{
		href: "/arcade",
		id: "arcade",
		line: "Lottery, Break the Safe, Giveaways, Coinflips and Super Jackpot on one page.",
		name: "The Arcade",
	},
	{
		href: "/arcade/climb",
		id: "climb",
		line: "A new tower every day, the same one for everybody.",
		name: "The Climb",
	},
	{
		href: "/arcade/farm",
		id: "farm",
		line: "A plot of your own in the arcade.",
		name: "Titan Farm",
	},
	{
		href: "/workshop",
		id: "workshop",
		line: "Design name tags, paints, chat lines and sounds.",
		name: "Workshop",
	},
	{
		href: "/contracts",
		id: "contracts",
		line: "Your contracts on the web. They used to live only in game.",
		name: "Contracts",
	},
	{
		href: "/titles",
		id: "titles",
		line: "A title of the day, and one owner per region every week.",
		name: "Titles",
	},
	{
		href: "/studio/film",
		id: "sfm",
		line: "Make a poster, a GIF or a clip.",
		name: "Studio",
	},
	{
		href: "/maps",
		id: "maps",
		line: "Every map, with a page of its own.",
		name: "Maps",
	},
	{
		href: "/secret-santa",
		id: "secret-santa",
		line: "A gift exchange from your Titan inventory, opened on 25 December.",
		name: "Secret Santa",
	},
	{
		href: "/supply",
		id: "supply",
		line: "Limited goods sold by Titan itself, delivered at their time.",
		name: "Supply Store",
	},
	{
		href: "/raids",
		id: "raids",
		line: "A new raid every day: bonus gems and experience on one gamemode.",
		name: "Daily Raid",
	},
];

/**
 * Under the hood, Titan 2 next to Titan 3. Rounded counts from the two code
 * bases.
 */
export const REBUILD: readonly { label: string; value: string }[] = [
	{ label: "PHP files rebuilt in TypeScript", value: "410" },
	{ label: "Test files (Titan 2 had none)", value: "965" },
	{ label: "Public API endpoints documented", value: "800" },
];
