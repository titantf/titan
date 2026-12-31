/**
 * Farm defence: request and response schemas of `/api/farm/defence`. The
 * crops, robots, goals and limits are zod free in ./farm-defence-rules, the
 * fight itself in ./farm-defence-engine.
 */
import { z } from "zod";

import { arcadePlayField } from "./arcade-play";
import { farmCropIdSchema } from "./farm";
import {
	DEFENCE,
	DEFENCE_CROP_IDS,
	DEFENCE_LIMITS,
} from "./farm-defence-rules";
import { playerRefSchema } from "./player-ref";
import type { PlayerRef } from "./stats";

/** `raid` is a fight for guild land (./farm-raid). */
export const defenceModeSchema = z.enum(["daily", "free", "raid"]);
export type DefenceMode = z.infer<typeof defenceModeSchema>;

/** `POST /api/farm/defence/runs`: a daily or a raid run names its day. */
export const defenceStartSchema = z.discriminatedUnion("mode", [
	z.object({ day: z.number().int().positive(), mode: z.literal("daily") }),
	z.object({ mode: z.literal("free") }),
	z.object({ day: z.number().int().positive(), mode: z.literal("raid") }),
]);
export type DefenceStartInput = z.infer<typeof defenceStartSchema>;

export const defenceRunSchema = z.object({
	/** The number of the daily challenge or of the raid's day, null on a free
	 * run. */
	day: z.number().int().positive().nullable(),
	id: z.string(),
	mode: defenceModeSchema,
	/** What the waves are drawn from. */
	seed: z.number().int().nonnegative(),
	startedAt: z.string(),
});
export type DefenceRunView = z.infer<typeof defenceRunSchema>;

const tick = z.number().int().min(0).max(DEFENCE_LIMITS.maxTicks);
const lane = z
	.number()
	.int()
	.min(0)
	.max(DEFENCE.lanes - 1);
const tile = z
	.number()
	.int()
	.min(0)
	.max(DEFENCE.tiles - 1);

export const defenceOrderSchema = z.discriminatedUnion("act", [
	z.object({
		act: z.literal("plant"),
		crop: z.enum(DEFENCE_CROP_IDS),
		lane,
		tick,
		tile,
	}),
	z.object({ act: z.literal("dig"), lane, tick, tile }),
	z.object({ act: z.literal("ready"), tick }),
]);

/**
 * `POST /api/farm/defence/runs/:id/finish`: what the player did and how long
 * the fight ran, never the result.
 */
export const defenceFinishSchema = z.object({
	orders: z.array(defenceOrderSchema).max(DEFENCE_LIMITS.maxOrders),
	ticks: tick,
});
export type DefenceFinishInput = z.infer<typeof defenceFinishSchema>;

const bestSchema = z.object({
	destroyed: z.number().int().nonnegative(),
	waves: z.number().int().nonnegative(),
});
export type DefenceBest = z.infer<typeof bestSchema>;

const raidResultSchema = z.object({
	/** Waves this run added: what it beat the player's best of the day by. */
	added: z.number().int().nonnegative(),
	/** Waves the row has to hold. */
	goal: z.number().int().positive(),
	held: z.boolean(),
	row: z.number().int().positive(),
	/** Waves the row holds after this run. */
	waves: z.number().int().nonnegative(),
});
export type DefenceRaidResult = z.infer<typeof raidResultSchema>;

export const defenceFinishResultSchema = z.object({
	/** The player's best of all time after this run. */
	allTime: bestSchema.nullable(),
	/** The player's best of this daily challenge after this run (null on other
	 * runs). */
	daily: bestSchema.nullable(),
	destroyed: z.number().int().nonnegative(),
	/** What the goals of the daily challenge this run reached first paid. */
	goals: z.object({
		/** Credits (cents) the weekly limit held back. */
		cappedCents: z.number().int().nonnegative(),
		creditsCents: z.number().int().nonnegative(),
		/** Goals this run was the first to reach. */
		reached: z.number().int().nonnegative(),
		seeds: z.array(farmCropIdSchema),
	}),
	/** True when this run raised a saved best. */
	newBest: z.boolean(),
	/** XP for the waves held; null when nothing was paid. */
	play: arcadePlayField,
	/** What a raid run did for its row; null on other runs, and when the raid
	 * was over before the run came in. */
	raid: raidResultSchema.nullable(),
	/** True on a raid run that did not count for its row: the raid was over, or
	 * the player defended another row that day. */
	raidMissed: z.boolean().optional(),
	/** Waves held. */
	waves: z.number().int().nonnegative(),
});
export type DefenceFinishResult = z.infer<typeof defenceFinishResultSchema>;

/** Error codes of `/api/farm/defence` a client may switch on. */
export const DEFENCE_ERRORS = {
	dayClosed: "DEFENCE_DAY_CLOSED",
	expired: "DEFENCE_RUN_EXPIRED",
	finished: "DEFENCE_RUN_FINISHED",
	notFound: "DEFENCE_RUN_NOT_FOUND",
	notYours: "DEFENCE_RUN_NOT_YOURS",
	raidClosed: "DEFENCE_RAID_CLOSED",
	raidElsewhere: "DEFENCE_RAID_ELSEWHERE",
	rejected: "DEFENCE_REPLAY_REJECTED",
} as const;

/* ------------------------------- leaderboard ------------------------------ */

export const DEFENCE_BOARD_SIZE = 25;

export interface DefenceBoardRow extends DefenceBest {
	player: PlayerRef;
	rank: number;
}

export interface DefenceBoard {
	/** The signed-in player's own row, null when signed out or without a run. */
	me: DefenceBoardRow | null;
	rows: DefenceBoardRow[];
}

/** `GET /api/farm/defence/leaderboard`. */
export interface DefenceLeaderboard {
	allTime: DefenceBoard;
	/** The number of today's challenge (UTC). */
	day: number;
	today: DefenceBoard;
}

const boardRowSchema = z.object({
	destroyed: z.number(),
	player: playerRefSchema,
	rank: z.number(),
	waves: z.number(),
});

const boardSchema = z.object({
	me: boardRowSchema.nullable(),
	rows: z.array(boardRowSchema),
});

/** Response doc of `GET /api/farm/defence/leaderboard` (the OpenAPI export). */
export const defenceLeaderboardSchema = z.object({
	allTime: boardSchema,
	day: z.number(),
	today: boardSchema,
});
