// The advent calendar's numbers, without zod, for client bundles
// (`@hype/contracts/advent` re-exports them next to its schemas). The server
// enforces every one of them; the page and the player docs quote them
// (apps/fumadocs/content/docs/community/advent-calendar.mdx).

/** Doors in a calendar. */
export const ADVENT_DOORS = 25;

/** Active play on Titan servers a door needs on its UTC day: 30 minutes. */
export const ADVENT_PLAY_SECONDS = 30 * 60;

/** Total play an account needs for rewards other than credits: 5 hours. */
export const ADVENT_TOTAL_PLAY_SECONDS = 5 * 3600;

/**
 * Credits (cents) a door pays in place of its other rewards while the account
 * is under `ADVENT_TOTAL_PLAY_SECONDS`.
 */
export const ADVENT_CONSOLATION_CENTS = 500;

/**
 * Doors dated before the calendar went live are snowed in. They can be dug
 * out during this many UTC days, the first being the day it went live.
 */
export const ADVENT_SNOW_DAYS = 7;

/** Doors a player must have opened to get the reminder before the last door. */
export const ADVENT_REMINDER_MIN_DOORS = 10;

/** How often the page asks the server for the play time again. */
export const ADVENT_REFRESH_SECONDS = 60;

/** Days after the last door during which the calendar stays up as a keepsake. */
export const ADVENT_KEEPSAKE_DAYS = 22;

/** Upper limits of one door's reward (staff edits are checked against them). */
export const ADVENT_REWARD_CAPS = {
	/** Credits in cents (500.00 credits). */
	credits: 50_000,
	gems: 500,
	itemQuantity: 5,
	luckycoins: 500,
	/** Parts in one door. */
	parts: 4,
	/** Months of Titan Plus (31 days each). */
	plusMonths: 12,
} as const;

export const ADVENT_FLAVOUR_MAX = 140;

export const ADVENT_REWARD_KINDS = [
	"credits",
	"gems",
	"luckycoins",
	"item",
	"flair",
	"plus",
] as const;
export type AdventRewardKind = (typeof ADVENT_REWARD_KINDS)[number];

/** What a door looks like to the viewer. */
export const ADVENT_DOOR_STATES = [
	/** Opened by the viewer: the reward is shown. */
	"opened",
	/** Today's door and the viewer has played enough: it can be opened now. */
	"ready",
	/** Today's door, not openable yet (not enough play, signed out, banned). */
	"today",
	/** Dated before the calendar went live and still inside the snow days. */
	"snowed",
	/** In the past and shut for good. */
	"missed",
	/** Not yet. */
	"future",
] as const;
export type AdventDoorState = (typeof ADVENT_DOOR_STATES)[number];

export const ADVENT_PHASES = ["upcoming", "open", "keepsake"] as const;
export type AdventPhase = (typeof ADVENT_PHASES)[number];

/** Whole minutes of play, rounded down (never shows the gate as met early). */
export const adventMinutes = (seconds: number): number =>
	Math.floor(Math.max(0, seconds) / 60);
