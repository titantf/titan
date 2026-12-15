/**
 * Advent calendar (`/advent`, `/api/advent/*`): request and response schemas.
 * The numbers live in ./advent-rules (zod free, for client bundles).
 *
 * A door's reward is a short list of parts. The API shows a reward only for a
 * door the viewer has opened: what an unopened door holds never leaves the
 * server on a player route (staff routes under `/api/advent/admin` do read it).
 */
import { z } from "zod";

import { staffReasonSchema } from "./admin";
import {
	ADVENT_DOOR_STATES,
	ADVENT_DOORS,
	ADVENT_FLAVOUR_MAX,
	ADVENT_PHASES,
	ADVENT_REWARD_CAPS,
} from "./advent-rules";

export {
	ADVENT_CONSOLATION_CENTS,
	ADVENT_DOOR_STATES,
	ADVENT_DOORS,
	ADVENT_FLAVOUR_MAX,
	ADVENT_KEEPSAKE_DAYS,
	ADVENT_PHASES,
	ADVENT_PLAY_SECONDS,
	ADVENT_REFRESH_SECONDS,
	ADVENT_REMINDER_MIN_DOORS,
	ADVENT_REWARD_CAPS,
	ADVENT_REWARD_KINDS,
	ADVENT_SNOW_DAYS,
	ADVENT_TOTAL_PLAY_SECONDS,
	type AdventDoorState,
	type AdventPhase,
	type AdventRewardKind,
	adventMinutes,
} from "./advent-rules";

const objectIdString = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");
const utcDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

/* ------------------------------ stored reward ------------------------------ */

/** One part of a door's reward as staff write it and the calendar stores it. */
export const adventRewardPartSchema = z.discriminatedUnion("kind", [
	z.object({
		/** Credits in cents. */
		amount: z.number().int().min(1).max(ADVENT_REWARD_CAPS.credits),
		kind: z.literal("credits"),
	}),
	z.object({
		amount: z.number().int().min(1).max(ADVENT_REWARD_CAPS.gems),
		kind: z.literal("gems"),
	}),
	z.object({
		amount: z.number().int().min(1).max(ADVENT_REWARD_CAPS.luckycoins),
		kind: z.literal("luckycoins"),
	}),
	z.object({
		/** StoreItem id. */
		itemId: objectIdString,
		kind: z.literal("item"),
		quantity: z.number().int().min(1).max(ADVENT_REWARD_CAPS.itemQuantity),
	}),
	z.object({
		/** Id in the flair catalogue (`@hype/contracts/flair-catalog`). */
		flairId: z.string().min(1).max(64),
		kind: z.literal("flair"),
	}),
	z.object({
		/** Months of Titan Plus (31 days each), added to any time left. */
		amount: z.number().int().min(1).max(ADVENT_REWARD_CAPS.plusMonths),
		kind: z.literal("plus"),
	}),
]);
export type AdventRewardPart = z.infer<typeof adventRewardPartSchema>;

export const adventRewardSchema = z
	.array(adventRewardPartSchema)
	.min(1)
	.max(ADVENT_REWARD_CAPS.parts);
export type AdventReward = z.infer<typeof adventRewardSchema>;

/* ------------------------------ shown reward ------------------------------- */

/** One part of a reward as the page shows it (names and art resolved). */
export const adventRewardViewSchema = z.discriminatedUnion("kind", [
	z.object({ amount: z.number(), kind: z.literal("credits") }),
	z.object({ amount: z.number(), kind: z.literal("gems") }),
	z.object({ amount: z.number(), kind: z.literal("luckycoins") }),
	z.object({
		/** True for an item that is opened for a random drop (a chest). */
		chest: z.boolean(),
		description: z.string(),
		image: z.string(),
		itemId: z.string(),
		kind: z.literal("item"),
		name: z.string(),
		quality: z.string(),
		quantity: z.number(),
	}),
	z.object({
		blurb: z.string(),
		flairId: z.string(),
		/** "Avatar hat", "Nameplate"… */
		flairKind: z.string(),
		kind: z.literal("flair"),
		name: z.string(),
		quality: z.string(),
	}),
	/** Months of Titan Plus. */
	z.object({ amount: z.number(), kind: z.literal("plus") }),
]);
export type AdventRewardView = z.infer<typeof adventRewardViewSchema>;

/* --------------------------------- the page -------------------------------- */

export const adventDoorSchema = z.object({
	/** UTC day `YYYY-MM-DD` the door belongs to. */
	date: utcDay,
	day: z.number().int().min(1).max(ADVENT_DOORS),
	/** The door's line of text, shown once the viewer has opened it. */
	flavour: z.string().nullable(),
	/** When the viewer opened it. */
	openedAt: z.string().nullable(),
	/** True when the 5 hour rule cut the reward down to credits. */
	reduced: z.boolean(),
	/** What the viewer got. Null for every door the viewer has not opened. */
	reward: z.array(adventRewardViewSchema).nullable(),
	/**
	 * True for the one snowed-in door the viewer can dig out right now (the
	 * oldest one still shut, with a played day to spend on it).
	 */
	snowReady: z.boolean(),
	state: z.enum(ADVENT_DOOR_STATES),
});
export type AdventDoor = z.infer<typeof adventDoorSchema>;

export const adventCalendarSchema = z.object({
	/** The keepsake wall comes down at this moment. */
	closesAt: z.string(),
	doors: z.array(adventDoorSchema),
	firstDate: utcDay,
	lastDate: utcDay,
	/** Doors dated before this moment's UTC day are snowed in. */
	liveAt: z.string(),
	/** 00:00 UTC of the next door's day, null when no door is left. */
	nextDoorAt: z.string().nullable(),
	phase: z.enum(ADVENT_PHASES),
	/** The snow days, null when the calendar went live on or before door 1. */
	snow: z
		.object({
			/** Snowed-in doors in the calendar. */
			doors: z.number(),
			/** Last UTC day (inclusive) a snowed-in door can be dug out. */
			lastDate: utcDay,
			/** True while that day has not passed. */
			open: z.boolean(),
		})
		.nullable(),
	/**
	 * Months of Titan Plus in the last door (0: none), so the page can say so
	 * before that door opens.
	 */
	lastDoorPlusMonths: z.number(),
	/** True when a keepsake is set for opening every door through the last. */
	streakKeepsake: z.boolean(),
	/** Door number whose day is today (UTC), or null. */
	today: z.number().nullable(),
	/** The server's UTC day. */
	todayDate: utcDay,
	year: z.number(),
});
export type AdventCalendarView = z.infer<typeof adventCalendarSchema>;

export const adventViewerSchema = z.object({
	/** A banned account cannot open doors. */
	banned: z.boolean(),
	/** True from 5 hours of total play: doors pay their whole reward. */
	fullRewards: z.boolean(),
	/** The streak keepsake the viewer was given, null when none (yet). */
	keepsake: z.array(adventRewardViewSchema).nullable(),
	/** Doors the viewer has opened. */
	opened: z.number(),
	/** Active seconds on Titan servers today (UTC). */
	playedTodaySeconds: z.number(),
	/** Snowed-in doors the viewer can still dig out with the days played so far. */
	snowAllowance: z.number(),
	/**
	 * First door the viewer opened on its own day, null when none. `intact`
	 * says whether every door from it up to yesterday's (or the last) was
	 * opened.
	 */
	streak: z.object({
		from: z.number().nullable(),
		intact: z.boolean(),
	}),
	/** All-time seconds on Titan servers (the 5 hour rule reads it). */
	totalPlaySeconds: z.number(),
});
export type AdventViewer = z.infer<typeof adventViewerSchema>;

/** `GET /api/advent`. `calendar` is null when there is none to show. */
export const adventStateSchema = z.object({
	calendar: adventCalendarSchema.nullable(),
	/** Null when signed out. */
	viewer: adventViewerSchema.nullable(),
});
export type AdventState = z.infer<typeof adventStateSchema>;

export const adventDayParamSchema = z.object({
	day: z.coerce.number().int().min(1).max(ADVENT_DOORS),
});

/** `POST /api/advent/doors/:day/open`. */
export const adventOpenResultSchema = z.object({
	/** True when the door was already open: nothing was paid by this call. */
	alreadyOpened: z.boolean(),
	day: z.number(),
	/** The streak keepsake, when this opening earned it. */
	keepsake: z.array(adventRewardViewSchema).nullable(),
	/** What the door paid. */
	paid: z.array(adventRewardViewSchema),
	/** True when the 5 hour rule cut the reward down to credits. */
	reduced: z.boolean(),
	state: adventStateSchema,
});
export type AdventOpenResult = z.infer<typeof adventOpenResultSchema>;

/* ---------------------------------- staff ---------------------------------- */

export const adventYearParamSchema = z.object({
	year: z.coerce.number().int().min(2026).max(2100),
});
export const adventDoorParamSchema = adventYearParamSchema.extend({
	day: z.coerce.number().int().min(1).max(ADVENT_DOORS),
});

/** `PUT /api/advent/admin/calendars/:year/doors/:day`. */
export const adventDoorEditSchema = staffReasonSchema.extend({
	flavour: z.string().trim().max(ADVENT_FLAVOUR_MAX).optional(),
	reward: adventRewardSchema,
});
export type AdventDoorEdit = z.input<typeof adventDoorEditSchema>;

/** `PUT /api/advent/admin/calendars/:year/streak-reward` (empty = none). */
export const adventStreakEditSchema = staffReasonSchema.extend({
	reward: z.array(adventRewardPartSchema).max(ADVENT_REWARD_CAPS.parts),
});
export type AdventStreakEdit = z.input<typeof adventStreakEditSchema>;

export const adventAdminDoorSchema = z.object({
	date: utcDay,
	day: z.number(),
	/** False once the door's day has begun: its reward is fixed. */
	editable: z.boolean(),
	flavour: z.string(),
	reward: z.array(adventRewardViewSchema),
});
export type AdventAdminDoor = z.infer<typeof adventAdminDoorSchema>;

/** `GET /api/advent/admin/calendars/:year`: the whole calendar, rewards included. */
export const adventAdminCalendarSchema = z.object({
	closesAt: z.string(),
	doors: z.array(adventAdminDoorSchema),
	liveAt: z.string(),
	streakReward: z.array(adventRewardViewSchema),
	/** False once the last door's day has begun. */
	streakRewardEditable: z.boolean(),
	year: z.number(),
});
export type AdventAdminCalendar = z.infer<typeof adventAdminCalendarSchema>;
