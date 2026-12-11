/**
 * The Climb wire contracts (`/api/climb/*`), shared by the API server and the
 * web client: the saved look (class and team), a run's start and finish, and
 * the leaderboard. The replay rules that judge a finish are in
 * ./climb-replay; the game rules in ./climb-engine.
 */
import { z } from "zod";

import { CLIMB_LIMITS } from "./climb-replay";
import type { PlayerRef } from "./stats";
import { tfClassSchema } from "./tf2-creations/common";

export const climbClassSchema = tfClassSchema;
export type ClimbClass = z.infer<typeof climbClassSchema>;

export const CLIMB_TEAMS = ["red", "blu"] as const;
export const climbTeamSchema = z.enum(CLIMB_TEAMS);
export type ClimbTeam = z.infer<typeof climbTeamSchema>;

/** The class and team a player climbs as. */
export const climbLookSchema = z.object({
	cls: climbClassSchema,
	team: climbTeamSchema,
});
export type ClimbLook = z.infer<typeof climbLookSchema>;

/** `GET /api/climb/look`: the saved look, null before the first save. */
export const climbLookResultSchema = z.object({
	look: climbLookSchema.nullable(),
});
export type ClimbLookResult = z.infer<typeof climbLookResultSchema>;

export const climbModeSchema = z.enum(["daily", "free"]);

/** `POST /api/climb/runs`: a daily run names the day it climbs. */
export const climbStartSchema = z.discriminatedUnion("mode", [
	z.object({ day: z.number().int().positive(), mode: z.literal("daily") }),
	z.object({ mode: z.literal("free") }),
]);
export type ClimbStartInput = z.infer<typeof climbStartSchema>;

export const climbRunSchema = z.object({
	/** The daily tower's number, null on a free climb. */
	day: z.number().int().positive().nullable(),
	id: z.string(),
	mode: climbModeSchema,
	/** The tower to climb (the day's own seed on a daily run). */
	seed: z.number().int().nonnegative(),
	startedAt: z.string(),
});
export type ClimbRunView = z.infer<typeof climbRunSchema>;

export const climbStepSchema = z.object({
	/** Milliseconds of climb time since the first step. */
	at: z.number().int().nonnegative().max(CLIMB_LIMITS.runTtlMs),
	side: z.union([z.literal(-1), z.literal(1)]),
});

/** `POST /api/climb/runs/:id/finish`: what the climber did, never the floor. */
export const climbFinishSchema = z.object({
	cls: climbClassSchema,
	steps: z.array(climbStepSchema).max(CLIMB_LIMITS.maxSteps),
});
export type ClimbFinishInput = z.infer<typeof climbFinishSchema>;

const bestSchema = z.object({
	cls: climbClassSchema,
	floor: z.number().int().nonnegative(),
});

export const climbFinishResultSchema = z.object({
	/** The player's best of all time after this run. */
	allTime: bestSchema.nullable(),
	coins: z.number().int().nonnegative(),
	/** The player's best on this daily tower after this run (null on a free climb). */
	daily: bestSchema.nullable(),
	death: z.enum(["fall", "time"]).nullable(),
	floor: z.number().int().nonnegative(),
	/** True when this run raised a saved best. */
	newBest: z.boolean(),
});
export type ClimbFinishResult = z.infer<typeof climbFinishResultSchema>;

/** Error codes of `/api/climb` a client may switch on. */
export const CLIMB_ERRORS = {
	dayClosed: "CLIMB_DAY_CLOSED",
	expired: "CLIMB_RUN_EXPIRED",
	finished: "CLIMB_RUN_FINISHED",
	notFound: "CLIMB_RUN_NOT_FOUND",
	notYours: "CLIMB_RUN_NOT_YOURS",
	rejected: "CLIMB_REPLAY_REJECTED",
} as const;

/* ------------------------------- leaderboard ------------------------------ */

export const CLIMB_BOARD_SIZE = 25;

export interface ClimbBoardRow {
	cls: ClimbClass;
	floor: number;
	player: PlayerRef;
	rank: number;
}

export interface ClimbBoard {
	/** The signed-in player's own row, null when signed out or without a climb. */
	me: ClimbBoardRow | null;
	rows: ClimbBoardRow[];
}

/** `GET /api/climb/leaderboard`. */
export interface ClimbLeaderboard {
	allTime: ClimbBoard;
	/** Today's daily tower number (UTC). */
	day: number;
	today: ClimbBoard;
}

const boardRowSchema = z.object({
	cls: climbClassSchema,
	floor: z.number(),
	player: z.object({
		avatar: z.string(),
		name: z.string(),
		nameColor: z.string(),
		steamId: z.string(),
	}),
	rank: z.number(),
});
const boardSchema = z.object({
	me: boardRowSchema.nullable(),
	rows: z.array(boardRowSchema),
});

/** Response doc of `GET /api/climb/leaderboard` (the OpenAPI export). */
export const climbLeaderboardSchema = z.object({
	allTime: boardSchema,
	day: z.number(),
	today: boardSchema,
});
