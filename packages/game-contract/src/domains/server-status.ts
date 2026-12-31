// Domain contract: server-admin, live server status (docs/game/SERVER-STATUS.md).
//
// `titan-server` reports a change the moment it happens and the backend
// applies it to the server's live document (`ServerLive`). Liveness and the
// public info (name, map, counts) come from the A2S poller, not from these
// events: they add what A2S can not give (SteamIDs, teams, classes, round
// state, waves). `server.heartbeat` stays as the full reconcile snapshot,
// sent every 5 minutes (60 s by plugins built before these events).
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { optionalText, ScoreboardScore, SteamId64 } from "../common";
import { defineEvent, EmptyResult } from "../registry";

/** Round states the plugin reports (`status` of the live document). */
export const SERVER_ROUND_STATES = [
	"Waiting",
	"Setup",
	"In Round",
	"In Wave",
] as const;
export type ServerRoundState = (typeof SERVER_ROUND_STATES)[number];

/** `server.player` actions. */
export const SERVER_PLAYER_ACTIONS = ["join", "update", "leave"] as const;

const count = z.number().int().min(0).max(1000).default(0);
const team = z.number().int().min(0).max(3).default(0);
const tfClass = z.number().int().min(0).max(9).default(0);

export const ServerMapPayload = z
	.object({
		gameVersion: optionalText(32),
		hostname: optionalText(128),
		locked: z.boolean().default(false),
		map: optionalText(128),
		/** MvM popfile mission ("" elsewhere). */
		mission: optionalText(128),
		pluginVersion: optionalText(32),
		/** Last free slots kept for Titan+ and staff (#1479); older plugins omit it. */
		reserved: z.number().int().min(0).max(1000).optional(),
		slots: count,
		smVersion: optionalText(32),
		totalWaves: count,
	})
	.strict();

export const serverMap = defineEvent({
	class: "session",
	description:
		"A map started (`OnMapStart`, after the configs ran). Sets map, mission, hostname, slots, password and versions of the server's live document and resets round state and waves. Players stay listed: they reconnect across the change.",
	domain: "server-admin",
	emitters: ["titan-server"],
	limits: { perServerPerMinute: 12 },
	payload: ServerMapPayload,
	result: EmptyResult,
	serverScoped: true,
	type: "server.map",
});

export const ServerChangingPayload = z
	.object({
		/** Humans in game when the change was asked for (0 = nobody was playing). */
		humans: count,
		/** The map the server is changing to. */
		map: optionalText(128),
	})
	.strict();

export const serverChanging = defineEvent({
	class: "session",
	description:
		"The server leaves its map for another one (`OnMapEnd` after a `changelevel`). Other servers' chat says `is changing to` (titantf/titan#1513); `server.map` follows once the new map runs. Not sent for a reload of the same map, a crash or a shutdown. One that arrives late is kept but not shown.",
	domain: "server-admin",
	emitters: ["titan-api"],
	immediate: true,
	limits: { perServerPerMinute: 12 },
	payload: ServerChangingPayload,
	result: EmptyResult,
	serverScoped: true,
	type: "server.changing",
});

export const ServerRoundPayload = z
	.object({
		/** MvM wave in progress or next (0 outside MvM). */
		currentWave: count,
		status: z.enum(SERVER_ROUND_STATES),
		totalWaves: count,
	})
	.strict();

export const serverRound = defineEvent({
	class: "session",
	description:
		"Round state or MvM wave changed: waiting for players, setup, round start, round end, wave start, wave end, mission complete. Sets status, current wave and total waves of the live document.",
	domain: "server-admin",
	emitters: ["titan-server"],
	limits: { perServerPerMinute: 60 },
	payload: ServerRoundPayload,
	result: EmptyResult,
	serverScoped: true,
	type: "server.round",
});

export const ServerPlayerPayload = z
	.object({
		action: z.enum(SERVER_PLAYER_ACTIONS),
		/** AFK in the game right now (#200); older plugins omit it. */
		afk: z.boolean().optional(),
		class: tfClass,
		name: optionalText(64),
		score: ScoreboardScore,
		steamId: SteamId64,
		team,
	})
	.strict();

export const serverPlayer = defineEvent({
	class: "session",
	description:
		"A human joined (`join`, also after a map change), changed team, class or AFK state (`update`) or left (`leave`). Updates the live player list. Display data only: no presence, rewards or value depend on it, and a late older event never undoes a newer one (per-player order by install and seq).",
	domain: "server-admin",
	emitters: ["titan-server"],
	limits: { perServerPerMinute: 900 },
	payload: ServerPlayerPayload,
	result: EmptyResult,
	serverScoped: true,
	type: "server.player",
});
