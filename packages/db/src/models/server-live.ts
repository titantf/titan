// Work package: servers. Live state of every game server: ONE document per
// server, updated in place (replaces the insert-per-beat heartbeat rows).
//
// Liveness and public info come from the A2S poller (Steam's server query
// protocol, answered by the engine whatever plugin runs); SteamIDs, teams,
// classes, round state and waves come from small game-plugin events, with a
// full plugin snapshot every 5 minutes as a reconcile. Each part records the
// source that last set it (`stamps`). docs/game/ARCHITECTURE.md §13.3.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** The A2S poller queries every enabled server this often. */
export const SERVER_LIVE_POLL_SECONDS = 15;
/** Missed polls in a row before a server is marked offline (3 x 15 s = 45 s). */
export const SERVER_LIVE_MAX_MISSES = 3;
/** The plugin sends a full reconcile snapshot this often (`server.heartbeat`). */
export const SERVER_LIVE_SNAPSHOT_SECONDS = 300;
/** Player-list departures remembered to reject a late (older) join. */
export const SERVER_LIVE_MAX_TOMBSTONES = 64;
/** Max players kept in the live list (the game allows 101 slots). */
export const SERVER_LIVE_MAX_PLAYERS = 101;

export const SERVER_LIVE_SOURCES = ["a2s", "plugin"] as const;
export type ServerLiveSource = (typeof SERVER_LIVE_SOURCES)[number];

/**
 * How the previous server process ended: a planned stop, a crash, no stop at
 * all (`vanished`: the machine died), or a host that does not say.
 */
export const SERVER_RESTART_CAUSES = [
	"planned",
	"crashed",
	"vanished",
	"unknown",
] as const;
export type ServerRestartCause = (typeof SERVER_RESTART_CAUSES)[number];

/** Who last set a part of the document, and the order key of that write. */
const stampSchema = new Schema(
	{
		at: { required: true, type: Date },
		/** Plugin install id (event id prefix); "" for A2S and the legacy route. */
		install: { default: "", type: String },
		/** Event seq inside `install` (0 when not an outbox event). */
		seq: { default: 0, type: Number },
		source: { enum: SERVER_LIVE_SOURCES, required: true, type: String },
	},
	{ _id: false }
);

const livePlayerSchema = new Schema(
	{
		/** AFK in the game; absent from A2S rows and older plugins. */
		afk: { type: Boolean },
		/** TF2 class id 0..9 (0 = none yet; see HEARTBEAT_TF2_CLASSES). */
		class: { default: 0, type: Number },
		joinedAt: { type: Date },
		name: { default: "", type: String },
		score: { default: 0, type: Number },
		/** SteamID64; "" for A2S rows (A2S never returns SteamIDs). */
		steamId: { default: "", type: String },
		/** Order key of the last write to this row (plugin rows only). */
		stamp: { type: stampSchema },
		/** 2 RED, 3 BLU, else spectator / unassigned. */
		team: { default: 0, type: Number },
		/** Since when the server has them on that team (#1747). */
		teamAt: { type: Date },
	},
	{ _id: false }
);

const tombstoneSchema = new Schema(
	{ stamp: { required: true, type: stampSchema }, steamId: String },
	{ _id: false }
);

/** Entity slots (edicts) in use, their peak since the last snapshot, the limit. */
const entitiesSchema = new Schema(
	{
		count: { required: true, type: Number },
		limit: { required: true, type: Number },
		peak: { required: true, type: Number },
	},
	{ _id: false }
);

const restartSchema = new Schema(
	{
		cause: { enum: SERVER_RESTART_CAUSES, required: true, type: String },
		/** The snapshot that showed the restart. */
		seenAt: { required: true, type: Date },
		startedAt: { required: true, type: Date },
	},
	{ _id: false }
);

const serverLiveSchema = new Schema(
	{
		/** A2S telemetry (admin page). Never bumps `revision`. */
		a2s: {
			default: () => ({}),
			type: new Schema(
				{
					/** Last A2S answer. */
					answeredAt: { default: null, type: Date },
					/** Answers in a row that counted nobody (#2202). */
					empty: { default: 0, min: 0, type: Number },
					/** Why the last poll failed ("" after an answer). */
					error: { default: "", type: String },
					/** Last poll (answered or not): tells readers the poller runs. */
					polledAt: { default: null, type: Date },
					/** Round-trip time of the last answered A2S_INFO (ms). */
					rttMs: { default: null, type: Number },
				},
				{ _id: false }
			),
		},
		bots: { default: 0, min: 0, type: Number },
		connecting: { default: 0, min: 0, type: Number },
		currentWave: { default: 0, min: 0, type: Number },
		/** Last sign of life before the last outage; null when none was seen. */
		downSince: { default: null, type: Date },
		gameVersion: { default: "", type: String },
		/** Real players who are not counted: our own target (#1950; plugin only). */
		hidden: { default: 0, min: 0, type: Number },
		hostname: { default: "", type: String },
		/** Last plugin departures (bounded), so an older join never re-adds a player who left. */
		left: { default: [], type: [tombstoneSchema] },
		/** Last time anything proved the server alive (A2S answer or plugin event). */
		lastSeenAt: { default: null, type: Date },
		/** The list was cleared when the server went down, and no full one came since. */
		listPartial: { default: false, type: Boolean },
		locked: { default: false, type: Boolean },
		map: { default: "", type: String },
		/** When the current map came on; null when its start was not seen. */
		mapSince: { default: null, type: Date },
		/** Consecutive missed A2S polls. */
		misses: { default: 0, min: 0, type: Number },
		mission: { default: "", type: String },
		/** The server's `sm_nextmap` (A2S_RULES); null while it does not know. */
		nextMap: { default: null, type: String },
		online: { default: false, type: Boolean },
		/** Plugin telemetry (admin page). */
		plugin: {
			default: () => ({}),
			type: new Schema(
				{
					/** Last plugin event or snapshot applied. */
					at: { default: null, type: Date },
					/** Entity slots at the last snapshot (#410); null from older plugins. */
					entities: { default: null, type: entitiesSchema },
					/** Last restart of the server process (#412); null until one is seen. */
					restart: { default: null, type: restartSchema },
					/** Last full snapshot (reconcile) applied. */
					snapshotAt: { default: null, type: Date },
					/** When the running server process started. */
					startedAt: { default: null, type: Date },
					/** Type of the last plugin event ("server.player", "heartbeat" ...). */
					type: { default: "", type: String },
				},
				{ _id: false }
			),
		},
		playerList: { default: [], type: [livePlayerSchema] },
		players: { default: 0, min: 0, type: Number },
		pluginVersion: { default: "", type: String },
		/** Last free slots kept for Titan+ and staff (#1479; plugin only). */
		reserved: { default: 0, min: 0, type: Number },
		/** Bumped on every change readers can see; the browser push keys on it. */
		revision: { default: 0, min: 0, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** Last online/offline transition. */
		since: { default: null, type: Date },
		slots: { default: 0, min: 0, type: Number },
		smVersion: { default: "", type: String },
		/** Which source last set each part, and the order key of that write. */
		stamps: {
			default: () => ({}),
			type: new Schema(
				{
					counts: { type: stampSchema },
					info: { type: stampSchema },
					list: { type: stampSchema },
					round: { type: stampSchema },
					versions: { type: stampSchema },
				},
				{ _id: false }
			),
		},
		/** "In Round" | "In Wave" | "Waiting" | "Setup" (plugin only). */
		status: { default: "", type: String },
		totalWaves: { default: 0, min: 0, type: Number },
		/** When `revision` last changed. */
		updatedAt: { default: null, type: Date },
		/** Optimistic-concurrency counter: every write, visible or not. */
		version: { default: 0, min: 0, type: Number },
	},
	{ collection: "server_live", versionKey: false }
);
serverLiveSchema.index({ serverId: 1 }, { unique: true });

export const ServerLiveModel = defineModel("ServerLive", serverLiveSchema);
export type ServerLive = InferSchemaType<typeof serverLiveSchema>;
