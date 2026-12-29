// MvM (§16): Novus MvM stats ingested from `mvm.wave` (per-player wave stats,
// `NovusSession` / `NovusWave`), `mvm.wave.cash` (money picked up after a won
// wave) and `mvm.mission.complete` (`NovusMissionCompletion`). All are server-scoped.
import { z } from "zod";

import { SteamId64 } from "../../common";
import { defineEvent } from "../../registry";
import { MVM_MAX_WAVES, MvmLoad, MvmMods } from "./mvm-estimate";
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

/** The longest time a wave can have: three hours, in seconds. */
const WAVE_MAX_SEC = 10_800;

export const MvmWavePlayer = z.object({
	/**
	 * Seconds of the fight without input while alive, from the last input on; a
	 * bot that plays for the player is no input (#1985). Older plugins do not
	 * count it: absent, not 0.
	 */
	afkSec: Clamped(0, WAVE_MAX_SEC).optional(),
	/** Seconds of the fight the player was alive in; `afkSec` is a part of them. */
	aliveSec: Clamped(0, WAVE_MAX_SEC).optional(),
	assists: MvmStat(5000),
	canteens: MvmStat(100),
	cash: MvmStat(100_000),
	class: z.number().int().min(0).max(9).default(0),
	/** Every class played in the wave (#1893); `class` is the last one. Older plugins send none. */
	classes: z
		.array(z.number().int().min(1).max(9))
		.max(9)
		.optional()
		.catch(undefined),
	damage: MvmStat(INT32_MAX),
	deaths: MvmStat(1000),
	giantDamage: MvmStat(INT32_MAX),
	giantKills: MvmStat(1000),
	/** Health given to other players (#1893). Older plugins do not count it: absent, not 0. */
	healing: Clamped(0, INT32_MAX).optional(),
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
 * these rules send no value, and their rows stay off the ranked boards too. The
 * server itself says "afk": everybody was (#1985).
 */
export const MVM_UNRANKED_REASONS = [
	"cheats",
	"skipped",
	"admin",
	"afk",
	"cash",
	"settings",
	"late",
] as const;
export type MvmUnrankedReason = (typeof MVM_UNRANKED_REASONS)[number];
const Unranked = z.enum(["", ...MVM_UNRANKED_REASONS]).optional();

/**
 * Why a run does not count at all (#1831): something changed the fight in a way
 * a player can't. It is saved like any other, but it is never ranked, never a
 * record and pays no bonus. Staff can say so about a saved run too (`staff`).
 */
export const MVM_INVALID_REASONS = [
	"cheats",
	"speed",
	"cash",
	"skipped",
	"god",
	"noclip",
	"teleport",
	"respawn",
	"spawned",
	"command",
	"staff",
] as const;
export type MvmInvalidReason = (typeof MVM_INVALID_REASONS)[number];

/** The first thing that made the run invalid; wave 0 is before the first wave. */
const Invalid = z
	.object({
		reason: z.enum(MVM_INVALID_REASONS).catch("command"),
		wave: Clamped(0, MVM_MAX_WAVES).optional(),
	})
	.optional();

/** The weapon lists a run can be played on (#1845), as `/balance/:list` names them. */
export const MVM_WEAPON_LISTS = ["x1000", "x1000-mvm", "x10", "ff2"] as const;
export type MvmWeaponList = (typeof MVM_WEAPON_LISTS)[number];

/**
 * What a run was played on (#1845). `lists` has the version of each weapon list
 * in use, as the server loaded it; 0 is the config file of that server version.
 * A list that changed in the middle of the run is in it twice, and the run is
 * unranked. `mission` is a fingerprint of the mission file: an edited mission
 * has another one. Older plugins send nothing, and so does a value that is not
 * understood: the run is saved without versions, it is never lost.
 */
export const MvmRunVersions = z.object({
	lists: z
		.array(
			z.object({
				list: z.enum(MVM_WEAPON_LISTS),
				version: z.number().int().min(0).max(INT32_MAX),
			})
		)
		.max(16),
	mission: z
		.string()
		.regex(/^[0-9a-f]{4,64}$/)
		.optional(),
	server: z.string().min(1).max(32).optional(),
});
export type MvmRunVersions = z.infer<typeof MvmRunVersions>;
const Versions = MvmRunVersions.optional().catch(undefined);

/**
 * The best ranked time before this one, and whether this one beats it. `best`
 * is in whole seconds, as plugins from before the milliseconds (#1832) read it;
 * `bestMs` is null when that time was saved in whole seconds.
 */
const TimeResult = {
	/**
	 * The players it does not count for: AFK for too much of it (#1985), or
	 * without a class in all of it (#3179), which is 0 of 0 seconds.
	 */
	afk: z.array(
		z.object({
			afkSec: z.number().int(),
			aliveSec: z.number().int(),
			steamId: SteamId64,
		})
	),
	best: z.number().nullable(),
	bestMs: z.number().int().nullable(),
	record: z.boolean(),
};

/**
 * The slowest seconds that still get 5, 4, 3 and 2 stars, in that order (#1483).
 * Empty while they are not known: the mission file can't be read and there are
 * too few clears.
 */
export const MvmStarTimesSchema = z.array(z.number().int()).max(4);

/** The longest time a mission can have: two days, in seconds. */
const MISSION_MAX_SEC = 172_800;

/** What the star times are worked out from (mvm-estimate.ts), sent by plugins since #1483. */
const Estimate = {
	load: MvmLoad.optional(),
	mods: MvmMods.optional(),
};

/**
 * The team the run counts for so far (#1443), as the plugin counted it; never
 * less than the players listed. Older plugins send none.
 */
const TeamSize = Clamped(1, MAX_PLAYERS).optional();

export const mvmWave = defineEvent({
	class: "progress",
	description:
		"An MvM wave ended (won or lost): per-player wave stats ingested as `NovusWave` rows of the game's `NovusSession`, with the stars of a won wave (#1483). Server-scoped; every listed player must be present.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 10 },
	payload: z.object({
		...Estimate,
		/** The same time in milliseconds (#1832); it is the one that counts. */
		durationMs: Clamped(0, WAVE_MAX_SEC * 1000).optional(),
		durationSec: Clamped(0, WAVE_MAX_SEC),
		endTick: z.number().int().min(0).default(0),
		/** The extended upgrade list was on (#1640): times of such runs are a group of their own. */
		extendedUpgrades: z.boolean().optional(),
		invalid: Invalid,
		map: MvmMapName,
		players: z.array(MvmWavePlayer).min(1).max(MAX_PLAYERS),
		popfile: MvmPopfile.default(""),
		sessionKey: SessionKey,
		startTick: z.number().int().min(0).default(0),
		success: z.boolean(),
		teamSize: TeamSize,
		unranked: Unranked,
		versions: Versions,
		wave: z.number().int().min(1).max(MVM_MAX_WAVES),
		x1000: z.boolean().optional(),
	}),
	referencedPlayers: (p) => p.players.map((x) => x.steamId),
	result: z.object({
		...TimeResult,
		missionId: z.string().nullable(),
		rows: z.number().int(),
		sessionId: z.string(),
		/** 1 to 5; null for a lost wave, or without star times for it. */
		stars: z.number().int().min(1).max(5).nullable(),
		/** The star times of this wave, empty when there were none. */
		times: MvmStarTimesSchema,
	}),
	serverScoped: true,
	type: "mvm.wave",
});

export const mvmWaveCash = defineEvent({
	class: "progress",
	description:
		"Money picked up after a won MvM wave, until its credits are final (#4723): added to the saved `NovusWave` rows of that wave and try. The last robots drop theirs as the wave ends, when `mvm.wave` is on its way. A player without such a row is left out, so nobody has to be present.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 10 },
	payload: z.object({
		players: z
			.array(z.object({ cash: MvmStat(100_000), steamId: SteamId64 }))
			.min(1)
			.max(MAX_PLAYERS),
		sessionKey: SessionKey,
		/** The `startTick` of its `mvm.wave`: a wave can be played more than once. */
		startTick: z.number().int().min(0),
		wave: z.number().int().min(1).max(MVM_MAX_WAVES),
	}),
	/** The rows it was added to. */
	result: z.object({ rows: z.number().int() }),
	serverScoped: true,
	type: "mvm.wave.cash",
});

export const mvmMissionComplete = defineEvent({
	class: "progress",
	description:
		"An MvM mission was completed: one `NovusMissionCompletion` row per present player, with its stars, credit grade and bonus XP (#1483). `fightSec` is the time of the mission: its won waves, without lost tries and breaks. `fightMs` is the same in milliseconds. Without both `durationSec` counts, the same number since that rule (before it, the full run from the start of wave 1). `creditsDropped` and `creditsAcquired` are TF2's own totals of the won waves, without bonus credits.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 2 },
	payload: z.object({
		...Estimate,
		creditsAcquired: Clamped(0, INT32_MAX).optional(),
		creditsDropped: Clamped(0, INT32_MAX).optional(),
		durationSec: Clamped(1, MISSION_MAX_SEC),
		/** The extended upgrade list was on (#1640): times of such runs are a group of their own. */
		extendedUpgrades: z.boolean().optional(),
		/** The won waves in milliseconds (#1832); it is the one that counts. */
		fightMs: Clamped(0, MISSION_MAX_SEC * 1000).optional(),
		fightSec: Clamped(0, MISSION_MAX_SEC).optional(),
		invalid: Invalid,
		map: MvmMapName,
		players: z.array(SteamId64).min(1).max(MAX_PLAYERS),
		popfile: MvmPopfile.default(""),
		sessionKey: SessionKey,
		teamSize: TeamSize,
		unranked: Unranked,
		versions: Versions,
		waves: z.number().int().min(1).max(MVM_MAX_WAVES),
		x1000: z.boolean().optional(),
	}),
	referencedPlayers: (p) => p.players,
	result: z.object({
		...TimeResult,
		/** The blueprint of each player who got one, on top of the bonus (#1895). */
		blueprints: z.array(
			z.object({ name: z.string(), quality: z.string(), steamId: SteamId64 })
		),
		/** The bonus XP of each player who got some, boosts included. */
		bonus: z.array(z.object({ steamId: SteamId64, xp: z.number() })),
		/** Null without credit totals (older plugins) or when nothing dropped. */
		creditGrade: z.enum(MVM_CREDIT_GRADES).nullable(),
		/**
		 * What each player got on top of the rating and for what, ready to show:
		 * "New PR, 12.4 s faster: +500 XP" (#1980). Players without one are left out.
		 */
		rewards: z.array(
			z.object({ lines: z.array(z.string()), steamId: SteamId64 })
		),
		rows: z.number().int(),
		sessionId: z.string(),
		/** 1 to 5; null without star times, or for a plugin from before the ranked rules. */
		stars: z.number().int().min(1).max(5).nullable(),
		/** The star times this run was rated with, empty when there were none. */
		times: MvmStarTimesSchema,
	}),
	serverScoped: true,
	type: "mvm.mission.complete",
});
