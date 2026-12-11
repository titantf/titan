// MvM (§16): Novus MvM stats ingested from `mvm.wave` (per-player wave stats,
// `NovusSession` / `NovusWave`) and `mvm.mission.complete`
// (`NovusMissionCompletion`). Both are server-scoped.
import { z } from "zod";

import { SteamId64 } from "../../common";
import { defineEvent } from "../../registry";

const MvmStat = (max: number) => z.number().int().min(0).max(max).default(0);

export const MvmWavePlayer = z.object({
	assists: MvmStat(5000),
	canteens: MvmStat(100),
	cash: MvmStat(100_000),
	class: z.number().int().min(0).max(9).default(0),
	damage: MvmStat(10_000_000),
	deaths: MvmStat(1000),
	giantDamage: MvmStat(10_000_000),
	giantKills: MvmStat(1000),
	kills: MvmStat(5000),
	score: MvmStat(100_000),
	steamId: SteamId64,
	tankDamage: MvmStat(10_000_000),
});

/** `sessionKey`: one MvM game on this install (the plugin's UUID; Novus `session` code). */
const SessionKey = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/u, "Invalid key");
const MapName = z.string().regex(/^[A-Za-z0-9_.-]{1,128}$/u, "Invalid map");
const Popfile = z.string().regex(/^[A-Za-z0-9_.-]{0,128}$/u, "Invalid popfile");

export const mvmWave = defineEvent({
	class: "progress",
	description:
		"An MvM wave ended (won or lost): per-player wave stats ingested as `NovusWave` rows of the game's `NovusSession`. Server-scoped; every listed player must be present.",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 10 },
	payload: z.object({
		durationSec: z.number().int().min(0).max(10_800),
		endTick: z.number().int().min(0).default(0),
		map: MapName,
		players: z.array(MvmWavePlayer).min(1).max(32),
		popfile: Popfile.default(""),
		sessionKey: SessionKey,
		startTick: z.number().int().min(0).default(0),
		success: z.boolean(),
		wave: z.number().int().min(1).max(100),
	}),
	referencedPlayers: (p) => p.players.map((x) => x.steamId),
	result: z.object({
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
		"An MvM mission was completed: one `NovusMissionCompletion` row per present player (time = mission duration).",
	domain: "presentation-gamemodes",
	emitters: ["titan-mvm"],
	limits: { perServerPerMinute: 2 },
	payload: z.object({
		durationSec: z.number().int().min(1).max(43_200),
		map: MapName,
		players: z.array(SteamId64).min(1).max(32),
		popfile: Popfile.default(""),
		sessionKey: SessionKey,
		waves: z.number().int().min(1).max(100),
	}),
	referencedPlayers: (p) => p.players,
	result: z.object({ rows: z.number().int(), sessionId: z.string() }),
	serverScoped: true,
	type: "mvm.mission.complete",
});
