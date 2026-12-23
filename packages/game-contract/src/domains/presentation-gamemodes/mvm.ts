// MvM (§16): Novus MvM stats ingested from `mvm.wave` (per-player wave stats,
// `NovusSession` / `NovusWave`) and `mvm.mission.complete`
// (`NovusMissionCompletion`). Both are server-scoped.
import { z } from "zod";

import { SteamId64 } from "../../common";
import { defineEvent } from "../../registry";
import { MVM_CREDIT_GRADES } from "./mvm-rating";

const INT32_MAX = 2_147_483_647;

/**
 * A measured number (stat, duration). Out-of-range values are clamped, never
 * rejected: a rejected `mvm.wave` drops the whole wave for everyone (#812:
 * damage on boosted-damage servers ran past the old 10M cap). Damage stats are
 * bounded only by the plugin's 32-bit ints.
 */
const Clamped = (min: number, max: number) =>
	z
		.number()
		.transform((n) =>
			Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : min
		);

const MvmStat = (max: number) => Clamped(0, max).default(0);

export const MvmWavePlayer = z.object({
	assists: MvmStat(5000),
	canteens: MvmStat(100),
	cash: MvmStat(100_000),
	class: z.number().int().min(0).max(9).default(0),
	damage: MvmStat(INT32_MAX),
	deaths: MvmStat(1000),
	giantDamage: MvmStat(INT32_MAX),
	giantKills: MvmStat(1000),
	kills: MvmStat(5000),
	score: MvmStat(100_000),
	steamId: SteamId64,
	tankDamage: MvmStat(INT32_MAX),
});

/** `sessionKey`: one MvM game on this install (the plugin's UUID; Novus `session` code). */
const SessionKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, "Invalid key");
/** TF2 servers go up to 100 players (`MAXPLAYERS` 101 with SourceTV). */
const MAX_PLAYERS = 100;

const UNSAFE_RE = /[^A-Za-z0-9_.-]/g;
const UGC_RE = /\.ugc\d+$/i;
const POP_RE = /\.pop$/i;

/** The last path part of `raw` (either slash), unsafe characters as `_`, cut to 128. */
function fileName(raw: string): string {
	const cut = Math.max(raw.lastIndexOf("/"), raw.lastIndexOf("\\"));
	return raw
		.slice(cut + 1)
		.replace(UNSAFE_RE, "_")
		.slice(0, 128);
}

/**
 * The map and popfile only name the mission for the stats catalogue, so they
 * are normalised instead of validated (#812): a wave the API refuses is lost
 * for everyone. Workshop maps (`workshop/name.ugc123`) and popfiles keep their
 * bare name (no path, no `.ugc` id or `.pop` extension); a name no catalogue
 * row has stores the wave without a mission.
 */
export function normalizeMvmMap(raw: string): string {
	return fileName(raw.replace(UGC_RE, ""));
}

export function normalizePopfile(raw: string): string {
	return fileName(raw.replace(POP_RE, ""));
}

export const MvmMapName = z
	.string()
	.max(1024)
	.transform(normalizeMvmMap)
	.pipe(z.string().min(1, "Invalid map"));
export const MvmPopfile = z.string().max(1024).transform(normalizePopfile);

/**
 * Why a run is off the ranked boards (#1443), "" when it is ranked: cheats were
 * on, waves were skipped, an admin helped, the settings were changed (Fast mode,
 * Chaos, run modifiers), or the run did not start at wave 1. Plugins from before
 * these rules send no value, and their rows stay off the ranked boards too.
 */
export const MVM_UNRANKED_REASONS = [
	"cheats",
	"skipped",
	"admin",
	"cash",
	"settings",
	"late",
] as const;
const Unranked = z.enum(["", ...MVM_UNRANKED_REASONS]).optional();

/** The best ranked time before this one, and whether this one beats it. */
const TimeResult = {
	best: z.number().nullable(),
	record: z.boolean(),
};

/** The slowest seconds that still get 5, 4, 3 and 2 stars, in that order (#1483). */
export const MvmStarTimesSchema = z.tuple([
	z.number().int(),
	z.number().int(),
	z.number().int(),
	z.number().int(),
]);

export const mvmWave = defineEvent({
	class: "progress",
	description:
		"An MvM wave ended (won or lost): per-player wave stats ingested as `NovusWave` rows of the game's `NovusSession`. Server-scoped; every listed player must be present.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 10 },
	payload: z.object({
		durationSec: Clamped(0, 10_800),
		endTick: z.number().int().min(0).default(0),
		map: MvmMapName,
		players: z.array(MvmWavePlayer).min(1).max(MAX_PLAYERS),
		popfile: MvmPopfile.default(""),
		sessionKey: SessionKey,
		startTick: z.number().int().min(0).default(0),
		success: z.boolean(),
		unranked: Unranked,
		wave: z.number().int().min(1).max(100),
		x1000: z.boolean().optional(),
	}),
	referencedPlayers: (p) => p.players.map((x) => x.steamId),
	result: z.object({
		...TimeResult,
		missionId: z.string().nullable(),
		rows: z.number().int(),
		sessionId: z.string(),
	}),
	serverScoped: true,
	type: "mvm.wave",
});

export const mvmMissionComplete = defineEvent({
	class: "progress",
	description:
		"An MvM mission was completed: one `NovusMissionCompletion` row per present player, with its stars, credit grade and bonus XP (#1483). `durationSec` is the full run from the start of wave 1, `fightSec` only the won waves. `creditsDropped` and `creditsAcquired` are TF2's own totals of the won waves, without bonus credits.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 2 },
	payload: z.object({
		creditsAcquired: Clamped(0, INT32_MAX).optional(),
		creditsDropped: Clamped(0, INT32_MAX).optional(),
		durationSec: Clamped(1, 43_200),
		fightSec: Clamped(0, 43_200).optional(),
		map: MvmMapName,
		players: z.array(SteamId64).min(1).max(MAX_PLAYERS),
		popfile: MvmPopfile.default(""),
		sessionKey: SessionKey,
		unranked: Unranked,
		waves: z.number().int().min(1).max(100),
		x1000: z.boolean().optional(),
	}),
	referencedPlayers: (p) => p.players,
	result: z.object({
		...TimeResult,
		/** The bonus XP of each player who got some, boosts included. */
		bonus: z.array(z.object({ steamId: SteamId64, xp: z.number() })),
		/** Null without credit totals (older plugins) or when nothing dropped. */
		creditGrade: z.enum(MVM_CREDIT_GRADES).nullable(),
		rows: z.number().int(),
		sessionId: z.string(),
		/** 1 to 5; null for a plugin from before the ranked rules. */
		stars: z.number().int().min(1).max(5).nullable(),
		/** The star times this run was rated with. */
		times: MvmStarTimesSchema,
	}),
	serverScoped: true,
	type: "mvm.mission.complete",
});
