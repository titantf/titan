/**
 * The TITAN 2.0 major update page (/titan-2). Everything the page says about
 * what is built lives here, and it is true today: a part reads "Live now" once
 * players can use it. The launch itself changes no status. A part that waits
 * for a feature flag names it (`flag`), and turns live with the flag.
 *
 * The six promises come from the 2017 "TITAN 2.0" trailer's title cards.
 */
import { GUILD_BASE_SEATS } from "@hype/contracts/guilds-rules";

/**
 * live: on the site now. partly: some of it is, the text says what.
 * building: in the works. later: queued after.
 */
export type Status = "live" | "partly" | "building" | "later";

/** The feature flags a part can wait for. */
export type PartFlag = "auctions";

export interface Dated {
	/** Live as soon as this flag is on, whatever `status` says. */
	flag?: PartFlag;
	status: Status;
}

/** What a part's sticker says with these flags. */
export const statusNow = (
	{ flag, status }: Dated,
	flags: Readonly<Record<PartFlag, boolean>>
): Status => (flag && flags[flag] ? "live" : status);

export const STATUS_LABEL: Record<Status, string> = {
	building: "In the works",
	later: "Coming later",
	live: "Live now",
	partly: "Partly live",
};

/**
 * The seasons on the page: Season 1 runs from December 2026 to 28 February
 * 2027 (#872), then each month of 2027 is one. Change it with the end of a season.
 */
export const SEASONS = [
	Date.UTC(2026, 11, 1),
	...Array.from({ length: 10 }, (_, m) => Date.UTC(2027, m + 2, 1)),
].map((start, i) => ({
	number: i + 1,
	startsAt: new Date(start).toISOString(),
}));

export interface Promise2017 extends Dated {
	/** The chapter it jumps to. */
	chapter: string;
	id: string;
	/** The trailer card's gist, in a few words. */
	line: string;
	name: string;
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
		status: "live",
	},
	{
		chapter: "factions",
		id: "factions",
		line: `Here as guilds: create or join one of up to ${GUILD_BASE_SEATS}.`,
		name: "Factions",
		status: "live",
	},
	{
		chapter: "birthdays",
		id: "birthdays",
		line: "Presents from friends, and one a year from Titan.",
		name: "Birthdays",
		status: "live",
	},
	{
		chapter: "law",
		id: "law",
		line: "Three strikes now, volunteer sheriffs later.",
		name: "Strikes and sheriffs",
		status: "partly",
	},
	{
		chapter: "auction",
		flag: "auctions",
		id: "auction",
		line: "Highest bid wins.",
		name: "Auction house",
		status: "later",
	},
];

export interface Chapter extends Dated {
	id: string;
	/** One word of the title to mark. */
	mark: string;
	/** The ledger promise it keeps, if it was one. */
	promise?: string;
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
		status: "live",
		title: "Seasons",
		world: "night",
	},
	{
		id: "factions",
		mark: "flag",
		promise: "factions",
		status: "live",
		title: "Raise a flag",
		world: "red",
	},
	{
		id: "birthdays",
		mark: "birthday",
		promise: "birthdays",
		status: "live",
		title: "Happy birthday, merc",
		world: "gold",
	},
	{
		id: "law",
		mark: "law",
		promise: "law",
		status: "partly",
		title: "The law comes to town",
		world: "paper",
	},
	{
		id: "store",
		mark: "Store",
		promise: "store",
		status: "live",
		title: "Store 2.0",
		world: "green",
	},
	{
		flag: "auctions",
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
	[String(SEASONS.length), "Seasons", "up to the end of 2027"],
	[String(GUILD_BASE_SEATS), "Mercs", "at most in a guild"],
	["3", "Strikes", "and you're out"],
	["5", "Season metals", "from Tin to Australium"],
];

/** The full list, for the fold at the end. */
export const CHANGES: readonly {
	group: string;
	items: readonly (readonly [string, Status, PartFlag?])[];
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
				"Email you can turn on: account mail, trade notices and a monthly recap",
				"live",
			],
		],
	},
	{
		group: "Your profile",
		items: [
			[
				"16 achievements, each a coin struck in Bronze, Silver, Gold and Australium",
				"live",
			],
			[
				"A years-of-service patch, and 1st Gen for players from before dates were kept",
				"live",
			],
			["Your best coins and medals at the top of your profile", "live"],
			[
				"Profile cosmetics: hats, frames, nameplates, effects, banners and name styles",
				"live",
			],
		],
	},
	{
		group: "Seasons",
		items: [
			["Seasons, each with its own colour", "live"],
			["Season XP from everything you already earn XP for", "live"],
			["Season levels, with badges at 5, 15, 30 and 50", "live"],
			["World and country boards, with a podium for the top three", "live"],
		],
	},
	{
		group: "Pets and the launcher",
		items: [
			["Pets: hatch them from eggs, breed them and look them up", "live"],
			["Pet expeditions: send your pets out and see what they bring", "live"],
			["The Titan Launcher for your PC", "live"],
		],
	},
	{
		group: "From the 2017 trailer",
		items: [
			[
				`Factions, here as guilds: create, join, ranks, up to ${GUILD_BASE_SEATS} members, a page and a board`,
				"live",
			],
			["Weekly guild rivals", "live"],
			["Faction wars and resources", "later"],
			["Birthday presents from your friends, wrapped until the day", "live"],
			["A birthday package from Titan every year: a Shop voucher", "live"],
			["A join message of your own with Titan+", "live"],
			["Strikes: three active ones are a permanent ban", "live"],
			["Sheriffs: community volunteers in four ranks", "later"],
			["Poses and Unusual effects for your profile, for credits", "live"],
			["The auction house", "later", "auctions"],
		],
	},
];
