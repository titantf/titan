// Dodgeball (§16): server-side Elo per kill and personal best rocket speed.
// Rules and the Elo formula, the player and server `dodgeball` sections,
// `dodgeball.kill` / `dodgeball.speed`, and the leaderboard and records reads.
import { z } from "zod";

import { SteamId64 } from "../../common";
import {
	defineEvent,
	defineSection,
	defineServerSection,
} from "../../registry";

/** Dodgeball skill rating bounds and Elo constants (legacy dodgeball/event.sp). */
export const DODGEBALL_RULES = {
	/** Elo K factor; the killer gains `diff × killerMultiplier`, the victim loses `diff`. */
	k: 16,
	killerMultiplier: 3,
	maxSr: 5000,
	/** At least this many players when the round started (legacy g_iDodgeball_StartingPlayers ≥ 4). */
	minStartingPlayers: 4,
	/** Plausibility cap of a rocket speed. */
	maxMph: 3000,
	/** Current season (season 1 columns are read-only history). */
	season: 2,
} as const;

/** Legacy rank names by SR (dodgeball/function.sp Dodgeball_NotifyDeath). */
export const DODGEBALL_TIERS = [
	{ max: 1499, name: "Bronze" },
	{ max: 1999, name: "Silver" },
	{ max: 2499, name: "Gold" },
	{ max: 2999, name: "Platinum" },
	{ max: 3499, name: "Diamond" },
	{ max: 3999, name: "Master" },
	{ max: Number.POSITIVE_INFINITY, name: "Grandmaster" },
] as const;

/**
 * Elo of one dodgeball kill: probability that the killer wins given both SRs,
 * the rounded K-weighted difference, and the clamped new ratings.
 */
export function dodgeballElo(killerSr: number, victimSr: number) {
	const probability = 1 / (10 ** ((victimSr - killerSr) / 400) + 1);
	const diff = Math.round(DODGEBALL_RULES.k * (1 - probability));
	const killerDelta = diff * DODGEBALL_RULES.killerMultiplier;
	const killer = Math.min(
		DODGEBALL_RULES.maxSr,
		Math.max(0, killerSr + killerDelta)
	);
	const victim = Math.max(0, victimSr - diff);
	return { diff, killer, killerDelta, victim, victimDelta: -diff };
}

/* -------------------------------- sections --------------------------------- */

export const DodgeballSectionSchema = z.object({
	seasonHigh: z.number().int().min(0),
	sr: z.number().int().min(0),
	topSpeed: z.number().int().min(0),
});
export type DodgeballSection = z.infer<typeof DodgeballSectionSchema>;

export const dodgeballSection = defineSection({
	description:
		"Dodgeball season 2: skill rating, season high and personal best rocket speed (mph).",
	domain: "presentation-gamemodes",
	name: "dodgeball",
	schema: DodgeballSectionSchema,
	visibility: "public",
});

const WorldRecord = z
	.object({
		mph: z.number().int().min(0),
		name: z.string(),
		steamId: z.string(),
	})
	.nullable();

export const DodgeballServerSectionSchema = z.object({
	season: z.number().int(),
	worldRecord: WorldRecord,
});

export const dodgeballServerSection = defineServerSection({
	description:
		"Dodgeball world record (season 2 top speed), for the `has broke the world record` announcement.",
	domain: "presentation-gamemodes",
	name: "dodgeball",
	schema: DodgeballServerSectionSchema,
});

/* ---------------------------------- events --------------------------------- */

export const DodgeballKillResult = z.object({
	diff: z.number().int(),
	killer: z.object({
		seasonHigh: z.number().int(),
		sr: z.number().int(),
	}),
	victim: z.object({ sr: z.number().int() }),
});
export type DodgeballKillResult = z.infer<typeof DodgeballKillResult>;

export const dodgeballKill = defineEvent({
	class: "progress",
	description:
		"A human killed another human in dodgeball (the actor is the killer). The server computes Elo (K=16, killer ×3, victim −diff), clamps to 0..5000 and keeps the season high. Rejected `NOT_ENOUGH_PLAYERS` below 4 starting players.",
	domain: "presentation-gamemodes",
	emitters: ["titan-dodgeball"],
	limits: { perPlayerPerMinute: 30, perServerPerMinute: 240 },
	payload: z.object({
		startingPlayers: z.number().int().min(0).max(101),
		victimSteamId: SteamId64,
	}),
	referencedPlayers: (p) => [p.victimSteamId],
	result: DodgeballKillResult,
	type: "dodgeball.kill",
});

export const dodgeballSpeed = defineEvent({
	class: "progress",
	description:
		"A rocket deflected by the actor reached `mph` (legacy sm_updatespeed). The server keeps the personal best (`$max`, ≤ 3 000 mph) and reports world-record breaks.",
	domain: "presentation-gamemodes",
	emitters: ["titan-dodgeball"],
	limits: { perPlayerPerMinute: 60 },
	payload: z.object({
		mph: z.number().int().min(1).max(DODGEBALL_RULES.maxMph),
	}),
	result: z.object({
		personalBest: z.number().int(),
		previousBest: z.number().int(),
		worldRecord: z.boolean(),
	}),
	type: "dodgeball.speed",
});

/* ------------------------------ read endpoints ----------------------------- */

export const DODGEBALL_METRICS = ["sr", "speed", "high"] as const;

export const DodgeballLeaderboardQuery = z.object({
	metric: z.enum(DODGEBALL_METRICS).default("sr"),
	page: z.coerce.number().int().min(0).max(1000).default(0),
	season: z.coerce.number().int().min(1).max(2).default(2),
});

export const DodgeballLeaderboardResponse = z.object({
	items: z.array(
		z.object({
			high: z.number().int(),
			name: z.string(),
			rank: z.number().int(),
			speed: z.number().int(),
			sr: z.number().int(),
			steamId: z.string(),
		})
	),
	metric: z.enum(DODGEBALL_METRICS),
	page: z.number().int(),
	pageSize: z.number().int(),
	season: z.number().int(),
});
export type DodgeballLeaderboardResponse = z.infer<
	typeof DodgeballLeaderboardResponse
>;

export const DodgeballRecordsResponse = DodgeballServerSectionSchema.extend({
	topSr: z
		.object({
			name: z.string(),
			sr: z.number().int().min(0),
			steamId: z.string(),
		})
		.nullable(),
});
export type DodgeballRecordsResponse = z.infer<typeof DodgeballRecordsResponse>;
