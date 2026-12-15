/**
 * Titan Farm: the crops, the numbers and the pure rules (drips, stages, days
 * and weeks). Shared by the server (which decides everything) and the web
 * (which only shows countdowns between server answers). Zod free: client
 * bundles import it. The request and response schemas live in ./farm.
 */
import { FRIEND_MIN_AGE_DAYS } from "./friends";

import {
	addRegenBonus,
	nextRegenInSeconds,
	type RegenClock,
	regenAt,
	regenFullInSeconds,
	regenSecondsToFull,
	spendRegen,
} from "./regen-clock";
import {
	DAY_MS,
	utcDay,
	utcWeek,
	utcWeekResetsAt,
	utcWeekStart,
} from "./utc-day";

export const FARM_CROP_IDS = [
	"squash",
	"cabbage",
	"peppers",
	"corn",
	"wheat",
	"pumpkin",
] as const;
export type FarmCropId = (typeof FARM_CROP_IDS)[number];

export interface FarmCrop {
	blurb: string;
	/** Credits (cents) a harvest pays, before the weekly cap. */
	creditsCents: number;
	/** Relative weight when a found seed is rolled (check-in, play time). */
	findWeight: number;
	id: FarmCropId;
	/** Chance in 1,000 that a harvest also drops an EXP pack or a cosmetic. */
	itemPermille: number;
	name: string;
	/** Seed Shop price (cents). */
	priceCents: number;
	/** Drips of water from planting to Harvest. */
	water: number;
	/** XP a harvest gives. */
	xp: number;
}

/** In order of size. Yields stay at or under 5.5 cents a drip (see `farmWeeklyBound`). */
export const FARM_CROPS: readonly FarmCrop[] = [
	{
		blurb: "Grows fast and fights back. A good first crop.",
		creditsCents: 300,
		findWeight: 40,
		id: "squash",
		itemPermille: 5,
		name: "Sentry Squash",
		priceCents: 150,
		water: 60,
		xp: 50,
	},
	{
		blurb: "Heals what it touches. The cross grows in on its own.",
		creditsCents: 620,
		findWeight: 25,
		id: "cabbage",
		itemPermille: 10,
		name: "Med Cabbage",
		priceCents: 300,
		water: 120,
		xp: 110,
	},
	{
		blurb: "Handle with gloves. Fins included.",
		creditsCents: 950,
		findWeight: 15,
		id: "peppers",
		itemPermille: 15,
		name: "Rocket Peppers",
		priceCents: 450,
		water: 180,
		xp: 170,
	},
	{
		blurb: "Every tenth kernel is a crit.",
		creditsCents: 1600,
		findWeight: 10,
		id: "corn",
		itemPermille: 25,
		name: "Crit Corn",
		priceCents: 750,
		water: 300,
		xp: 300,
	},
	{
		blurb: "Bake it, slice it, eat it mid-fight. Heavy approved.",
		creditsCents: 2600,
		findWeight: 6,
		id: "wheat",
		itemPermille: 40,
		name: "Sandvich Wheat",
		priceCents: 1200,
		water: 480,
		xp: 500,
	},
	{
		blurb: "Push it to the barn. The biggest harvest on the farm.",
		creditsCents: 3960,
		findWeight: 4,
		id: "pumpkin",
		itemPermille: 60,
		name: "Payload Pumpkin",
		priceCents: 1800,
		water: 720,
		xp: 780,
	},
];

export const isFarmCropId = (value: string): value is FarmCropId =>
	(FARM_CROP_IDS as readonly string[]).includes(value);

export function farmCrop(id: FarmCropId): FarmCrop {
	const crop = FARM_CROPS.find((c) => c.id === id);
	if (!crop) {
		throw new Error(`Unknown crop ${id}`);
	}
	return crop;
}

/* --------------------------------- numbers -------------------------------- */

export const FARM_RULES = {
	/** Bonus drips may stack up to this (check-in, friend thanks). */
	bonusCap: 150,
	/** Bonus drips of the daily check-in. */
	checkInDrips: 20,
	/** Seeds of the daily check-in (rolled by `findWeight`). */
	checkInSeeds: 1,
	/** A follow both ways must be this old before friends can water each other (./friends). */
	friendMinAgeDays: FRIEND_MIN_AGE_DAYS,
	/** Bonus drips the giver gets back for watering a friend. */
	friendThanksDrips: 2,
	/** Most drips one friend watering may pour. */
	friendWaterMax: 10,
	/** Friends one player may water per UTC day. */
	friendsPerDay: 5,
	/** Found seeds from play time per UTC day. */
	playFindsPerDay: 3,
	/** One in this many play rolls finds a seed. */
	playFindOdds: 2,
	/** Seconds of active (not AFK) play per roll. */
	playRollSeconds: 1800,
	/** Regen fills only up to this. */
	regenCap: 50,
	/** One drip every this many milliseconds while below `regenCap`. */
	regenMs: 4 * 60 * 1000,
	/** Most seeds of one crop per Seed Shop purchase. */
	seedBuyMax: 10,
	/** Chance in 100 that a harvest gives a seed of the same crop back. */
	seedBackPercent: 10,
	/** Farm credits paid per player per UTC week (cents). */
	weeklyCapCents: 20_000,
} as const;

/** Watering choices: one drip, ten, or everything the crop still needs. */
export const FARM_WATER_AMOUNTS = [1, 10, "all"] as const;
export type FarmWaterAmount = (typeof FARM_WATER_AMOUNTS)[number];

export const FARM_STAGES = ["Seedling", "Tree", "Fruit", "Harvest"] as const;
export type FarmStage = 0 | 1 | 2 | 3;
/** Share of the crop's water at which each stage starts. */
export const FARM_STAGE_AT = [0, 0.3, 0.7, 1] as const;

/* ---------------------------------- drips --------------------------------- */

export interface DripClock {
	/** When the next regen tick counts from (ms since epoch). */
	at: number;
	/** Drips stored at `at`. */
	drips: number;
}

// The tank math is shared with the other arcade games in ./regen-clock; the
// farm keeps its own field name (`drips`) and its numbers (`FARM_RULES`).
const tank = (clock: DripClock): RegenClock => ({
	at: clock.at,
	count: clock.drips,
});
const dripClock = (clock: RegenClock): DripClock => ({
	at: clock.at,
	drips: clock.count,
});

/**
 * Drips at `now`, from the stored count and its timestamp. Regen adds one
 * per `regenMs` until `regenCap`; a count at or above the cap (bonus drips)
 * never regenerates and restarts the clock at `now`, so spending below the
 * cap later starts a fresh 4 minutes. A clock in the future (clock skew) is
 * treated as `now`.
 */
export const dripsAt = (clock: DripClock, now: number): DripClock =>
	dripClock(regenAt(tank(clock), now, FARM_RULES));

/** Add bonus drips (check-in, friend thanks): may pass the regen cap, never `bonusCap`. */
export const addBonusDrips = (
	clock: DripClock,
	amount: number,
	now: number
): DripClock => dripClock(addRegenBonus(tank(clock), amount, now, FARM_RULES));

/** Spend drips (the caller checked there are enough). Regen continues from the same clock. */
export const spendDrips = (
	clock: DripClock,
	amount: number,
	now: number
): DripClock => dripClock(spendRegen(tank(clock), amount, now, FARM_RULES));

/** Seconds to the next regen drip (null when regen is idle: at or above the cap). */
export const nextDripInSeconds = (
	clock: DripClock,
	now: number
): number | null => nextRegenInSeconds(tank(clock), now, FARM_RULES);

/**
 * Seconds until regen reaches the cap, from the drips held and the seconds to
 * the next drip (0 when already there). Clients use it between server answers.
 */
export const secondsToFull = (
	drips: number,
	nextDripIn: number | null
): number => regenSecondsToFull(drips, nextDripIn, FARM_RULES);

/** Seconds until regen reaches the cap (0 when already there). */
export const fullInSeconds = (clock: DripClock, now: number): number =>
	regenFullInSeconds(tank(clock), now, FARM_RULES);

/* --------------------------------- stages --------------------------------- */

export function farmStage(water: number, need: number): FarmStage {
	const share = need > 0 ? water / need : 0;
	let stage: FarmStage = 0;
	FARM_STAGE_AT.forEach((at, i) => {
		if (share >= at) {
			stage = i as FarmStage;
		}
	});
	return stage;
}

export const farmProgress = (water: number, need: number): number =>
	need > 0 ? Math.min(1, Math.max(0, water / need)) : 0;

/** Drips one watering pours: the choice, capped by the drips held and the water still needed. */
export function waterToPour(
	amount: FarmWaterAmount,
	drips: number,
	stillNeeded: number
): number {
	const wanted = amount === "all" ? stillNeeded : amount;
	return Math.max(0, Math.min(wanted, drips, stillNeeded));
}

/* ------------------------------ days and weeks ---------------------------- */

/** UTC day key, `YYYY-MM-DD`. */
export const farmDay = utcDay;

/** Start of the UTC week (Monday 00:00 UTC) holding `now`. */
export const farmWeekStart = utcWeekStart;

/** UTC week key: the Monday it starts on, `YYYY-MM-DD`. */
export const farmWeek = utcWeek;

export const farmWeekResetsAt = utcWeekResetsAt;

/**
 * The share of `cents` the weekly credit cap still allows after `paidCents`
 * this week. Every arcade game that pays credits goes through this one cap.
 */
export const farmWeeklyPay = (paidCents: number, cents: number): number =>
	Math.max(0, Math.min(cents, FARM_RULES.weeklyCapCents - paidCents));

/** The weekly cap as the games show it. */
export const farmWeekState = (paidCents: number, now: Date) => ({
	capCents: FARM_RULES.weeklyCapCents,
	paidCents,
	resetsAt: farmWeekResetsAt(now).toISOString(),
});

export { nextUtcDay } from "./utc-day";

/* ------------------------------ economy bound ----------------------------- */

/**
 * Most drips one player can pour from their own sources in one UTC week:
 * regen the whole week, a full bonus store carried in, every check-in and
 * every friend thanks. Water poured by friends is theirs, not this player's.
 */
export function farmMaxOwnDripsPerWeek(): number {
	const r = FARM_RULES;
	const weekMs = 7 * DAY_MS;
	return (
		Math.floor(weekMs / r.regenMs) +
		r.bonusCap +
		7 * r.checkInDrips +
		7 * r.friendsPerDay * r.friendThanksDrips
	);
}

/**
 * Upper bound of the credits one player's own drips can harvest in a UTC
 * week, whatever seeds they buy or find: the best yield per drip times the
 * week's drips plus the water a crop carried in from the week before.
 */
export function farmWeeklyBound(): number {
	const bestPerDrip = Math.max(
		...FARM_CROPS.map((c) => c.creditsCents / c.water)
	);
	const carried = Math.max(...FARM_CROPS.map((c) => c.water)) - 1;
	return Math.floor(bestPerDrip * (farmMaxOwnDripsPerWeek() + carried));
}
