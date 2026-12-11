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
import type { PlayerRegion } from "./player-regions";
import {
	isPlayerRegion,
	PLAYER_REGIONS,
	playerRegionName,
} from "./player-regions";

/** The four colours a title can have (web chip fill and chat tag). */
export const TITLE_TONES = ["gold", "red", "blue", "green"] as const;
export type TitleTone = (typeof TITLE_TONES)[number];

/** Chat colour of each tone (RRGGBB): the tag before the name in game. */
export const TITLE_TONE_HEX: Readonly<Record<TitleTone, string>> = {
	blue: "7DB4E6",
	gold: "E7B53B",
	green: "8CC152",
	red: "F2695C",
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
	"crown",
] as const;
export type TitleIcon = (typeof TITLE_ICONS)[number];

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
	/** Short name on the chip and the chat tag ("Gift Giver", "SEA Owner"). */
	name: string;
	period: TitlePeriod;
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
 */
const DAILY = [
	{
		how: "Gift Titan Plus, gift cards or a shopping cart to the most different players.",
		icon: "gift",
		id: "gift-giver",
		minimum: 3,
		minimumText: "3 players",
		name: "Gift Giver",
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
		name: "Fast Learner",
		tone: "blue",
		unit: "xp",
		verb: "earned",
	},
	{
		how: "Play the longest on a team. Time spent AFK or spectating does not count.",
		icon: "clock",
		id: "clock-puncher",
		minimum: 7200,
		minimumText: "2 hours",
		name: "Clock Puncher",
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
		name: "Contract Killer",
		tone: "blue",
		unit: { one: "contract", other: "contracts" },
		verb: "completed",
	},
	{
		how: "Complete the most challenges.",
		icon: "checks",
		id: "task-master",
		minimum: 3,
		minimumText: "3 challenges",
		name: "Task Master",
		tone: "blue",
		unit: { one: "challenge", other: "challenges" },
		verb: "completed",
	},
	{
		how: "Sell on the market to the most different buyers.",
		icon: "store",
		id: "arms-dealer",
		minimum: 3,
		minimumText: "3 buyers",
		name: "Arms Dealer",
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
		name: "Coin Shark",
		tone: "green",
		unit: { one: "player at coinflip", other: "players at coinflip" },
		verb: "beat",
	},
	{
		how: "Get likes on your activity posts from the most different players.",
		icon: "heart",
		id: "crowd-pleaser",
		minimum: 5,
		minimumText: "5 players",
		name: "Crowd Pleaser",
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
		name: "Helping Hand",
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

/** Least time played (on a team, not AFK) in the week to win a region: 5 hours. */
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
	icon: "crown",
	id: regionOwnerId(region),
	label: `Owner of ${playerRegionName(region)}`,
	minimum: REGION_OWNER_MIN_SECONDS,
	minimumText: "5 hours played in the week",
	name: `${REGION_SHORT[region]} Owner`,
	period: "week",
	tone: "gold",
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

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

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
		return `${integer.format(value)} XP`;
	}
	const count = integer.format(value);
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
 * The title beside a player's name on every player reference: the id of the
 * highest-priority title they hold now, and the short names of the others
 * (shown in the chip's tooltip). Absent or null when they hold none.
 */
export interface TitleRef {
	id: string;
	others?: string[];
}

/** Tooltip of the chip: full name, how it was won, and the other titles held. */
export function titleTooltip(ref: TitleRef): string {
	const def = titleDef(ref.id);
	if (!def) {
		return "";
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
