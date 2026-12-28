// Deathrun times (#4164): the finished runs of titan-deathrun, the start and
// finish area of each map, and the reads of the plugin.
//
// - `deathrun.run`: a runner reached the finish. The server keeps every run and
//   the best one per player, map, weapon group and kind of run;
// - `deathrun.area`: staff set the start or the finish of a map, for all
//   servers;
// - `GET /deathrun/map`, `/own`, `/board`: areas and records, a player's own
//   times, the best runners.
import { z } from "zod";

import { SteamId64, UnixSeconds } from "../../common";
import { defineEvent } from "../../registry";

/** Weapon multipliers with records of their own. */
export const DEATHRUN_WEAPON_GROUPS = ["normal", "x10", "x1000"] as const;
export type DeathrunWeaponGroup = (typeof DEATHRUN_WEAPON_GROUPS)[number];

export const DEATHRUN_LIMITS = {
	/** Rows of the in-game list. */
	boardRows: 10,
	/** Longest side of an area. */
	maxAreaSide: 8192,
	/** No round is longer than an hour. */
	maxMs: 3_600_000,
	/** Nobody runs a course in under a second. */
	minMs: 1000,
} as const;

const MAP_RE = /^[\w./-]+$/;
const MapName = z.string().min(1).max(128).regex(MAP_RE, "Invalid map name");
const Group = z.enum(DEATHRUN_WEAPON_GROUPS);
const Ms = z
	.number()
	.int()
	.min(DEATHRUN_LIMITS.minMs)
	.max(DEATHRUN_LIMITS.maxMs);

const Coordinate = z.number().int().min(-32_768).max(32_768);

/** An area of a map: its lowest corner, then its highest one. */
export const DeathrunArea = z
	.tuple([
		Coordinate,
		Coordinate,
		Coordinate,
		Coordinate,
		Coordinate,
		Coordinate,
	])
	.refine(
		(box) =>
			[0, 1, 2].every((axis) => {
				const side = (box[axis + 3] ?? 0) - (box[axis] ?? 0);
				return side >= 1 && side <= DEATHRUN_LIMITS.maxAreaSide;
			}),
		"An area needs its lowest corner first and sides of 1 to 8192 units"
	);
export type DeathrunArea = z.infer<typeof DeathrunArea>;

/** Who has the best time. */
const RecordHolder = z
	.object({ ms: z.number().int(), name: z.string(), steamId: z.string() })
	.nullable();

export const DeathrunRunResult = z.object({
	/** Their best time now, this run included. */
	best: z.number().int(),
	/** This run is their new best time. */
	personalRecord: z.boolean(),
	/** Runners with a time like this one. */
	players: z.number().int(),
	/** Their best time before, null for the first finish. */
	previousBest: z.number().int().nullable(),
	/** The record before this run. */
	previousRecord: RecordHolder,
	/** Place of their best time, 1 for the record; equal times share a place. */
	rank: z.number().int(),
	/** This run is the new record of the map. */
	record: z.boolean(),
});
export type DeathrunRunResult = z.infer<typeof DeathrunRunResult>;

export const deathrunRun = defineEvent({
	class: "progress",
	description:
		"A runner reached the finish of a Deathrun map alive, from the start of the round. `free`: a free run, or a round without a player as Death; those have records of their own, as each weapon group has. An equal time is no new record. Rejected `NO_AREAS` on a map without a start and a finish.",
	domain: "presentation-gamemodes",
	emitters: ["titan-deathrun"],
	limits: { perPlayerPerMinute: 10, perServerPerMinute: 240 },
	payload: z.object({
		free: z.boolean(),
		group: Group,
		map: MapName,
		ms: Ms,
	}),
	result: DeathrunRunResult,
	type: "deathrun.run",
});

const Areas = z.object({
	finish: DeathrunArea.nullable(),
	start: DeathrunArea.nullable(),
});

export const deathrunArea = defineEvent({
	class: "admin",
	description:
		"Staff set the start or the finish of a Deathrun map, for every server. Without `area` the map gets the one it came with back. Needs the config flag (`i`) on all servers.",
	domain: "presentation-gamemodes",
	emitters: ["titan-deathrun"],
	limits: { perPlayerPerMinute: 20 },
	payload: z.object({
		area: DeathrunArea.nullable(),
		map: MapName,
		which: z.enum(["start", "finish"]),
	}),
	result: Areas,
	type: "deathrun.area",
});

/* ------------------------------ read endpoints ----------------------------- */

export const DeathrunMapQuery = z.object({ group: Group, map: MapName });

export const DeathrunMapResponseSchema = Areas.extend({
	map: z.string(),
	/** The best time with a player as Death, and of the free runs. */
	records: z.object({ free: RecordHolder, normal: RecordHolder }),
});
export type DeathrunMapResponse = z.infer<typeof DeathrunMapResponseSchema>;

export const DeathrunOwnQuery = DeathrunMapQuery.extend({
	steamId: SteamId64,
});

const Own = z
	.object({ ms: z.number().int(), rank: z.number().int() })
	.nullable();

export const DeathrunOwnResponseSchema = z.object({ free: Own, normal: Own });
export type DeathrunOwnResponse = z.infer<typeof DeathrunOwnResponseSchema>;

export const DeathrunBoardQuery = DeathrunMapQuery.extend({
	free: z.enum(["0", "1"]).default("0"),
	steamId: SteamId64.optional().describe("Whose own best is wanted"),
});

export const DeathrunBoardResponseSchema = z.object({
	items: z.array(
		z.object({
			finishedAt: UnixSeconds,
			ms: z.number().int(),
			name: z.string(),
			rank: z.number().int(),
			steamId: z.string(),
		})
	),
	own: Own,
	/** Runners with a time. */
	players: z.number().int(),
});
export type DeathrunBoardResponse = z.infer<typeof DeathrunBoardResponseSchema>;
