/**
 * The TITAN 2.0 major update page (/titan-2). Everything the page says about
 * what is built lives here, so launch day is one edit: flip a status.
 *
 * The six promises come from the 2017 "TITAN 2.0" trailer's title cards.
 */

/** live: on the site now. building: in the works. later: queued after. */
export type Status = "live" | "building" | "later";

export const STATUS_LABEL: Record<Status, string> = {
	building: "In the works",
	later: "Coming later",
	live: "Live now",
};

export interface Promise2017 {
	/** The chapter it jumps to. */
	chapter: string;
	id: string;
	/** The trailer card's gist, in a few words. */
	line: string;
	name: string;
	status: Status;
}

export const PROMISES: readonly Promise2017[] = [
	{
		chapter: "profiles",
		id: "profiles",
		line: "See any player's items and statistics.",
		name: "Player profiles",
		status: "live",
	},
	{
		chapter: "store",
		id: "store",
		line: "A web store with a cart and fast equips.",
		name: "Store 2.0",
		status: "building",
	},
	{
		chapter: "factions",
		id: "factions",
		line: "Create or join a faction of up to 50.",
		name: "Factions",
		status: "building",
	},
	{
		chapter: "birthdays",
		id: "birthdays",
		line: "A package every year, gifts from your faction.",
		name: "Birthdays",
		status: "building",
	},
	{
		chapter: "law",
		id: "law",
		line: "Three strikes, and volunteer sheriffs.",
		name: "Strikes and sheriffs",
		status: "building",
	},
	{
		chapter: "auction",
		id: "auction",
		line: "Bid with tickets. Highest bid wins.",
		name: "Auction house",
		status: "later",
	},
];

export interface Chapter {
	id: string;
	/** One word of the title to mark. */
	mark: string;
	/** The ledger promise it keeps, if it was one. */
	promise?: string;
	status: Status;
	title: string;
	/** The colour of the band behind it. */
	world: "blu" | "red" | "gold" | "night" | "paper" | "green";
}

export const CHAPTERS: readonly Chapter[] = [
	{
		id: "home",
		mark: "home",
		status: "live",
		title: "A new home",
		world: "blu",
	},
	{
		id: "profiles",
		mark: "profiles",
		promise: "profiles",
		status: "live",
		title: "Player profiles, for real",
		world: "paper",
	},
	{
		id: "seasons",
		mark: "Seasons",
		status: "building",
		title: "Seasons",
		world: "night",
	},
	{
		id: "factions",
		mark: "flag",
		promise: "factions",
		status: "building",
		title: "Raise a flag",
		world: "red",
	},
	{
		id: "birthdays",
		mark: "birthday",
		promise: "birthdays",
		status: "building",
		title: "Happy birthday, merc",
		world: "gold",
	},
	{
		id: "law",
		mark: "law",
		promise: "law",
		status: "building",
		title: "The law comes to town",
		world: "paper",
	},
	{
		id: "store",
		mark: "Store",
		promise: "store",
		status: "building",
		title: "Store 2.0",
		world: "green",
	},
	{
		id: "auction",
		mark: "Going",
		promise: "auction",
		status: "later",
		title: "Going, going",
		world: "night",
	},
];

/** By the numbers. Every figure is a rule of the update, not a guess. */
export const NUMBERS: readonly (readonly [string, string, string])[] = [
	["6", "Promises", "from the 2017 trailer"],
	["64", "Coins", "16 achievements, 4 metals each"],
	["12", "Seasons", "a year, one a month"],
	["50", "Mercs", "to a faction"],
	["3", "Strikes", "and you're out"],
	["4", "Sheriff ranks", "earned by reporting"],
];

/** The full list, for the fold at the end. */
export const CHANGES: readonly {
	group: string;
	items: readonly [string, Status][];
}[] = [
	{
		group: "The site",
		items: [
			[
				"A new titan.tf: a feed, a forum, profiles and leaderboards in one place",
				"live",
			],
			[
				"Team colours for the whole site: RED, BLU and more, in light and dark",
				"live",
			],
			["The Quiet look, for fewer moving parts", "live"],
			["TF2 class silhouettes for players without a picture", "live"],
			["Coinflips, jackpots, safes and lotteries", "live"],
			["Gift shop: Titan+ passes and gift cards for friends", "live"],
			[
				"Email you can turn on: receipts, trade notices and a monthly recap",
				"building",
			],
		],
	},
	{
		group: "Your profile",
		items: [
			[
				"16 achievements, each a coin struck in Bronze, Silver, Gold and Australium",
				"building",
			],
			[
				"A years-of-service patch, and 1st Gen for players from before dates were kept",
				"building",
			],
			["Your best coins and your patch next to your name", "building"],
			[
				"Profile cosmetics: hats, frames, nameplates, effects, banners and name styles",
				"building",
			],
		],
	},
	{
		group: "Seasons",
		items: [
			["A new season every month, with its own colour", "building"],
			["Season XP from everything you already earn XP for", "building"],
			["Season levels, with badges at 5, 15, 30 and 50", "building"],
			["World and country boards, with a podium for the top three", "building"],
		],
	},
	{
		group: "From the 2017 trailer",
		items: [
			[
				"Factions: create, join, ranks, up to 50 members, a page and a board",
				"building",
			],
			["Faction wars and resources", "later"],
			[
				"A birthday package every year, gifts from your faction, a join message",
				"building",
			],
			[
				"Strikes: three and it's permanent, each one expires after six months",
				"building",
			],
			["Sheriffs: community volunteers in four ranks", "building"],
			[
				"The Wardrobe: stances, taunts, avatars and unusuals, priced in play time",
				"building",
			],
			["The auction house", "later"],
		],
	},
];
