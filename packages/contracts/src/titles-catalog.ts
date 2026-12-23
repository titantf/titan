// Titles: the catalogue and the rules clients and the API share.
//
// A title is held by ONE player for a period and then moves on:
//   - daily titles: held for one UTC day by whoever topped the day before;
//   - region owner: held for one UTC week (Monday to Monday), one per player
//     region (./player-regions), by whoever earned the most XP in game the
//     week before. It is the only title with a benefit (an XP boost).
//
// Pure and zod free: client bundles, the API and the game snapshot all read
// names, tones and wording from here. Do not copy the list anywhere else.
import { fullNumber } from "./number-format";
import {
	isPlayerRegion,
	PLAYER_REGIONS,
	type PlayerRegion,
	playerRegionName,
} from "./player-regions";
import { type UnusualEffectView, unusualLine } from "./unusual-effects";

/**
 * The colours a title can have (web chip fill and chat tag): one per family
 * of the titles of the day, and one for each region owner, named after the
 * region (#1432).
 */
export const TITLE_TONES = [
	"gold",
	"red",
	"blue",
	"green",
	"sea",
	"eu",
	"na",
	"sa",
	"oce",
	"asia",
	"mea",
] as const;
export type TitleTone = (typeof TITLE_TONES)[number];

/** Chat colour of each tone (RRGGBB): the tag before the name in game. */
export const TITLE_TONE_HEX: Readonly<Record<TitleTone, string>> = {
	asia: "FF8585",
	blue: "7DB4E6",
	eu: "74AEFF",
	gold: "E7B53B",
	green: "8CC152",
	mea: "F0D264",
	na: "B79BFF",
	oce: "FFAA4D",
	red: "F2695C",
	sa: "9BDD5C",
	sea: "35D6BE",
};

export const TITLE_ICONS = [
	"gift",
	"zap",
	"clock",
	"scroll",
	"checks",
	"store",
	"coins",
	"heart",
	"lifebuoy",
	// A globe turned to the region, for its owner.
	"globe-sea",
	"globe-eu",
	"globe-na",
	"globe-sa",
	"globe-oce",
	"globe-asia",
	"globe-mea",
] as const;
export type TitleIcon = (typeof TITLE_ICONS)[number];
/** The icon of a region owner title. */
export type TitleGlobeIcon = `globe-${PlayerRegion}`;

export type TitlePeriod = "day" | "week";

/** How a winning number is put into words. */
type TitleUnit = "xp" | "time" | { one: string; other: string };

export interface TitleDef {
	/** One line: how it is won. */
	how: string;
	icon: TitleIcon;
	id: string;
	/** Full name for tooltips ("Owner of Southeast Asia"); the short name for daily titles. */
	label: string;
	/** The least that can win (in the unit the number is stored in: seconds for time). */
	minimum: number;
	/** The minimum in words ("3 players"). */
	minimumText: string;
	/** Short name on the chip and the chat tag ("Secret Saxton", "SEA Owner"). */
	name: string;
	period: TitlePeriod;
	/** What puts a player with nothing counted yet on the board. */
	start: string;
	tone: TitleTone;
	unit: TitleUnit;
	/** Verb before the number: "gifted" + "14 players". */
	verb: string;
}

type DailyDef = Omit<TitleDef, "label" | "period">;

/**
 * The daily titles, highest priority first: when a player holds several, the
 * first one here is the chip beside their name and the others sit in its
 * tooltip. Giving comes first (the title this feature started from), then
 * playing, then trading, then the community ones.
 *
 * The ids are what is stored, so a title keeps its id and its history when it
 * gets a new name (the names changed in #1432, services/titles/item-info.ts
 * renames the items).
 */
const DAILY = [
	{
		how: "Gift Titan Plus, gift cards, items, supply orders, eggs or chests to the most different players.",
		icon: "gift",
		id: "gift-giver",
		minimum: 3,
		minimumText: "3 players",
		name: "Secret Saxton",
		start: "Gift another player to get on the board.",
		tone: "red",
		unit: { one: "player", other: "players" },
		verb: "gifted",
	},
	{
		how: "Earn the most XP in game. XP packs and the collection book do not count.",
		icon: "zap",
		id: "fast-learner",
		minimum: 5000,
		minimumText: "5,000 XP",
		name: "Tryhard Hat",
		start: "Earn XP in game to get on the board.",
		tone: "blue",
		unit: "xp",
		verb: "earned",
	},
	{
		how: "Play the longest on a team. Time spent AFK counts; spectating does not.",
		icon: "clock",
		id: "clock-puncher",
		minimum: 7200,
		minimumText: "2 hours",
		name: "Lives in Spawn",
		start: "Play on a team to get on the board.",
		tone: "blue",
		unit: "time",
		verb: "played",
	},
	{
		how: "Complete the most contracts.",
		icon: "scroll",
		id: "contract-killer",
		minimum: 3,
		minimumText: "3 contracts",
		name: "Mann for Hire",
		start: "Complete a contract to get on the board.",
		tone: "blue",
		unit: { one: "contract", other: "contracts" },
		verb: "completed",
	},
	{
		how: "Complete the most campaign contract goals.",
		icon: "checks",
		id: "task-master",
		minimum: 3,
		minimumText: "3 goals",
		name: "Cart Pusher",
		start: "Complete a campaign goal to get on the board.",
		tone: "blue",
		unit: { one: "goal", other: "goals" },
		verb: "completed",
	},
	{
		how: "Sell on the market to the most different buyers.",
		icon: "store",
		id: "arms-dealer",
		minimum: 3,
		minimumText: "3 buyers",
		name: "Hat Dealer",
		start: "Sell something on the market to get on the board.",
		tone: "green",
		unit: { one: "buyer", other: "buyers" },
		verb: "sold to",
	},
	{
		how: "Win coinflips against the most different players.",
		icon: "coins",
		id: "coin-shark",
		minimum: 3,
		minimumText: "3 players",
		name: "Random Crit",
		start: "Win a coinflip to get on the board.",
		tone: "green",
		unit: { one: "player at coinflip", other: "players at coinflip" },
		verb: "beat",
	},
	{
		how: "Get likes on your posts from the most different players.",
		icon: "heart",
		id: "crowd-pleaser",
		minimum: 5,
		minimumText: "5 players",
		name: "Conga Leader",
		start: "Get a like on one of your posts to get on the board.",
		tone: "red",
		unit: { one: "player", other: "players" },
		verb: "got post likes from",
	},
	{
		how: "Get likes on your forum replies from the most different players.",
		icon: "lifebuoy",
		id: "helping-hand",
		minimum: 3,
		minimumText: "3 players",
		name: "Pocket Medic",
		start: "Get a like on one of your forum replies to get on the board.",
		tone: "red",
		unit: { one: "player", other: "players" },
		verb: "got forum likes from",
	},
] as const satisfies readonly DailyDef[];

export type DailyTitleId = (typeof DAILY)[number]["id"];

export const DAILY_TITLES: readonly TitleDef[] = DAILY.map((def) => ({
	...def,
	label: def.name,
	period: "day" as const,
}));

export const DAILY_TITLE_IDS: readonly DailyTitleId[] = DAILY.map((d) => d.id);

/* ------------------------------ region owner ------------------------------ */

/** Extra XP a region owner earns in game while holding the title, in percent. */
export const REGION_OWNER_XP_BOOST_PCT = 15;

/** Name of that boost wherever players see their active boosts (site, docs, `!boosts`). */
export const REGION_OWNER_BOOST_NAME = "Region owner";

/** Least time played (on a team, AFK included) in the week to win a region: 5 hours. */
export const REGION_OWNER_MIN_SECONDS = 5 * 3600;

const REGION_PREFIX = "region-owner:";

/** Short region code on the chip and the chat tag. */
const REGION_SHORT: Readonly<Record<PlayerRegion, string>> = {
	asia: "Asia",
	eu: "EU",
	mea: "MEA",
	na: "NA",
	oce: "OCE",
	sa: "SA",
	sea: "SEA",
};

export const regionOwnerId = (region: PlayerRegion): string =>
	`${REGION_PREFIX}${region}`;

/** The region of a region owner title id, null for every other id. */
export function regionOfTitle(id: string): PlayerRegion | null {
	if (!id.startsWith(REGION_PREFIX)) {
		return null;
	}
	const region = id.slice(REGION_PREFIX.length);
	return isPlayerRegion(region) ? region : null;
}

const regionOwnerDef = (region: PlayerRegion): TitleDef => ({
	how: `Earn the most XP in game in a week among players from ${playerRegionName(region)}.`,
	icon: `globe-${region}`,
	id: regionOwnerId(region),
	label: `Owner of ${playerRegionName(region)}`,
	minimum: REGION_OWNER_MIN_SECONDS,
	minimumText: "5 hours played in the week",
	name: `${REGION_SHORT[region]} Owner`,
	period: "week",
	start: "Earn XP in game this week to get on the board.",
	tone: region,
	unit: "xp",
	verb: "earned",
});

export const REGION_TITLES: readonly TitleDef[] = PLAYER_REGIONS.map((r) =>
	regionOwnerDef(r.id)
);

/** Every title, highest priority first: region owners outrank the daily titles. */
export const ALL_TITLES: readonly TitleDef[] = [
	...REGION_TITLES,
	...DAILY_TITLES,
];

const BY_ID = new Map(ALL_TITLES.map((def) => [def.id, def]));
const PRIORITY = new Map(ALL_TITLES.map((def, i) => [def.id, i]));

export const titleDef = (id: string): TitleDef | null => BY_ID.get(id) ?? null;

/** Sort key: lower shows first. Unknown ids go last. */
export const titlePriority = (id: string): number =>
	PRIORITY.get(id) ?? ALL_TITLES.length;

/** XP boost of a title in percent (0 for titles without a benefit). */
export const titleXpBoostPct = (id: string): number =>
	regionOfTitle(id) ? REGION_OWNER_XP_BOOST_PCT : 0;

/* --------------------------------- wording -------------------------------- */

/** "6 h 12 min", "45 min" (whole minutes, rounded down). */
export function formatPlayed(seconds: number): string {
	const minutes = Math.max(0, Math.floor(seconds / 60));
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** The number alone, with its unit: "14 players", "48,210 XP", "6 h 12 min". */
export function titleAmountText(id: string, value: number): string {
	const unit = titleDef(id)?.unit;
	if (unit === "time") {
		return formatPlayed(value);
	}
	if (unit === "xp") {
		return `${fullNumber(Math.round(value))} XP`;
	}
	const count = fullNumber(Math.round(value));
	if (!unit) {
		return count;
	}
	return `${count} ${value === 1 ? unit.one : unit.other}`;
}

/**
 * The winning number in plain words, as a verb phrase that reads after a name
 * or after "You": "gifted 14 players", "earned 48,210 XP in game".
 */
export function titleValueText(id: string, value: number): string {
	const def = titleDef(id);
	if (!def) {
		return titleAmountText(id, value);
	}
	const amount = titleAmountText(id, value);
	return def.unit === "xp"
		? `${def.verb} ${amount} in game`
		: `${def.verb} ${amount}`;
}

/* ----------------------------- player references -------------------------- */

/**
 * The title beside a player's name on every player reference. Since #945 it
 * is the title they wear (the item in their Title slot): `id` is the store
 * item id, with the words and colour to show. Absent or null when they wear
 * none, whatever titles they hold.
 */
export interface TitleRef {
	/** "RRGGBB", the colour the title shows on the site. */
	color?: string;
	/**
	 * The title's own gradient spec ("sweep 7 FF7A7A FFC36B", #1343,
	 * ./title-gradient.ts); absent on a solid title. Titles with a preset
	 * (Titan+, the titles of the day, region owners) are known by `key` instead.
	 */
	gradient?: string;
	id: string;
	/** Registry key of a title a role or result brings ("plus"), ./title-keys.ts. */
	key?: string;
	/** The words shown ("Secret Saxton", "Admin"). */
	name?: string;
	others?: string[];
	/** The effect of the worn copy when it is Unusual (#1449). */
	unusual?: UnusualEffectView;
}

/** Tooltip of the chip: full name, how it was won, and the other titles held. */
export function titleTooltip(ref: TitleRef): string {
	const def = titleDef(ref.id);
	if (!def) {
		return [ref.name, ref.unusual ? unusualLine(ref.unusual) : ""]
			.filter(Boolean)
			.join(", ");
	}
	const held =
		def.period === "week"
			? `${def.label}, region owner this week`
			: `${def.label}, title of the day`;
	const others = ref.others?.length
		? `. Also holds ${ref.others.join(", ")}`
		: "";
	return `${held}${others}`;
}
