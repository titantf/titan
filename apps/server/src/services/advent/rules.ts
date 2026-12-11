// Advent calendar rules as pure functions (no database, no clock): which
// phase a calendar is in, what state a door is in, how many snowed-in doors a
// player may dig out, what a door pays under the 5 hour rule, and whether a
// streak is intact. Everything is in UTC days (`YYYY-MM-DD` strings, which
// sort like dates).
import type {
	AdventPhase,
	AdventRewardKind,
} from "@hype/contracts/advent-rules";
import {
	ADVENT_CONSOLATION_CENTS,
	ADVENT_PLAY_SECONDS,
	ADVENT_SNOW_DAYS,
	ADVENT_TOTAL_PLAY_SECONDS,
} from "@hype/contracts/advent-rules";
import type { mongoose } from "@hype/db";

export const DAY_MS = 86_400_000;

/** UTC day `YYYY-MM-DD` of a moment. */
export const utcDayKey = (d: Date): string => d.toISOString().slice(0, 10);

/** 00:00 UTC of a `YYYY-MM-DD` day. */
export const dayStart = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

/** The UTC day `n` days after `day` (negative = before). */
export const addDays = (day: string, n: number): string =>
	utcDayKey(new Date(dayStart(day).getTime() + n * DAY_MS));

/** A StoreItem id as the calendar stores it. */
export type ItemRef = mongoose.Types.ObjectId;

/**
 * A stored reward part: the same shape as the schema in
 * packages/db/src/models/advent.ts, so parts go into the models unchanged.
 */
export interface PartLike {
	amount?: number | null;
	flairId?: string | null;
	itemId?: ItemRef | null;
	kind: AdventRewardKind;
	quantity?: number | null;
}

export interface DoorLike {
	date: string;
	day: number;
	flavour?: string | null;
	reward: PartLike[];
}

export interface CalendarLike {
	closesAt: Date;
	doors: DoorLike[];
	liveAt: Date;
	streakReward?: PartLike[] | null;
	year: number;
}

/** Doors in day order (the stored order is not trusted). */
export const sortedDoors = (cal: CalendarLike): DoorLike[] =>
	[...cal.doors].sort((a, b) => a.day - b.day);

export const firstDate = (cal: CalendarLike): string =>
	sortedDoors(cal)[0]?.date ?? "";

export const lastDoor = (cal: CalendarLike): DoorLike | undefined =>
	sortedDoors(cal).at(-1);

export const lastDate = (cal: CalendarLike): string =>
	lastDoor(cal)?.date ?? "";

/**
 * `upcoming` before `liveAt`, `open` through the last door's UTC day,
 * `keepsake` until `closesAt` (nothing can be opened), then `closed`.
 */
export function calendarPhase(
	cal: CalendarLike,
	now: Date
): AdventPhase | "closed" {
	if (now.getTime() >= cal.closesAt.getTime()) {
		return "closed";
	}
	if (now.getTime() < cal.liveAt.getTime()) {
		return "upcoming";
	}
	return utcDayKey(now) > lastDate(cal) ? "keepsake" : "open";
}

export interface SnowWindow {
	/** UTC days a snowed-in door can be dug out on, first to last. */
	days: string[];
	/** Snowed-in door numbers, oldest first. */
	doors: number[];
	lastDate: string;
}

/**
 * The snow rule of a calendar: doors dated before the UTC day it went live
 * are snowed in, and can be dug out on the first `ADVENT_SNOW_DAYS` UTC days
 * from that day (never after the last door's day). Null when no door is
 * snowed in.
 */
export function snowWindow(cal: CalendarLike): SnowWindow | null {
	const liveDay = utcDayKey(cal.liveAt);
	const doors = sortedDoors(cal)
		.filter((d) => d.date < liveDay)
		.map((d) => d.day);
	if (doors.length === 0) {
		return null;
	}
	const last = lastDate(cal);
	const days: string[] = [];
	for (let i = 0; i < ADVENT_SNOW_DAYS; i += 1) {
		const day = addDays(liveDay, i);
		if (day > last) {
			break;
		}
		days.push(day);
	}
	return { days, doors, lastDate: days.at(-1) ?? liveDay };
}

/** True while snowed-in doors can still be dug out. */
export const snowOpen = (
	snow: SnowWindow | null,
	phase: AdventPhase | "closed",
	today: string
): boolean => snow !== null && phase === "open" && today <= snow.lastDate;

/**
 * One snowed-in door per UTC day of the snow days on which the player played
 * the 30 minutes, oldest door first. `opened` is how many the player has dug
 * out. `next` is the only snowed-in door that can be opened now, or null.
 */
export function snowStanding(input: {
	opened: number;
	/** Active seconds per UTC day. */
	played: ReadonlyMap<string, number>;
	snow: SnowWindow;
	today: string;
}): { allowance: number; next: number | null } {
	const { opened, played, snow, today } = input;
	const playedDays = snow.days.filter(
		(day) => day <= today && (played.get(day) ?? 0) >= ADVENT_PLAY_SECONDS
	).length;
	const left = Math.max(0, snow.doors.length - opened);
	const allowance = Math.min(left, Math.max(0, playedDays - opened));
	return {
		allowance,
		next: allowance > 0 ? (snow.doors[opened] ?? null) : null,
	};
}

export type BaseDoorState = "today" | "snowed" | "missed" | "future";

/** A door's state before the viewer is taken into account. */
export function baseDoorState(
	cal: CalendarLike,
	door: DoorLike,
	now: Date
): BaseDoorState {
	const phase = calendarPhase(cal, now);
	if (phase === "upcoming") {
		return "future";
	}
	if (phase !== "open") {
		return "missed";
	}
	const today = utcDayKey(now);
	if (door.date === today) {
		return "today";
	}
	if (door.date > today) {
		return "future";
	}
	const snow = snowWindow(cal);
	return snow?.doors.includes(door.day) && today <= snow.lastDate
		? "snowed"
		: "missed";
}

/**
 * What a door pays. From 5 hours of total play: the whole reward. Under it:
 * the reward's credits, plus one small consolation in place of everything
 * else (`reduced`). A reward of credits only is never reduced.
 */
export function payable(
	reward: PartLike[],
	totalPlaySeconds: number
): { paid: PartLike[]; reduced: boolean } {
	const others = reward.some((p) => p.kind !== "credits");
	if (!others || totalPlaySeconds >= ADVENT_TOTAL_PLAY_SECONDS) {
		return { paid: reward, reduced: false };
	}
	const credits = reward
		.filter((p) => p.kind === "credits")
		.reduce((sum, p) => sum + (p.amount ?? 0), 0);
	return {
		paid: [{ amount: credits + ADVENT_CONSOLATION_CENTS, kind: "credits" }],
		reduced: true,
	};
}

/**
 * The streak: `from` is the first door the player opened on its own day, and
 * it is intact when every door from it through `upTo` was opened on its own
 * day too. Snowed-in doors dug out later do not count either way.
 */
export function streakOf(
	doorDays: readonly number[],
	upTo: number
): { from: number | null; intact: boolean } {
	if (doorDays.length === 0) {
		return { from: null, intact: false };
	}
	const opened = new Set(doorDays);
	const from = Math.min(...doorDays);
	for (let day = from; day <= upTo; day += 1) {
		if (!opened.has(day)) {
			return { from, intact: false };
		}
	}
	return { from, intact: true };
}

/** 00:00 UTC of the first door dated after today, or null. */
export function nextDoorAt(cal: CalendarLike, now: Date): Date | null {
	const today = utcDayKey(now);
	const next = sortedDoors(cal).find((d) => d.date > today);
	return next ? dayStart(next.date) : null;
}
