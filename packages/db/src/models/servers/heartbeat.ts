// Heartbeat: legacy `heartbeat_ping` (status snapshots from the plugin),
// `heartbeat_players` (players present at a ping) and `heartbeat_seed`
// ("looking for players" requests).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";
import {
	EPHEMERAL_RETENTION_SECONDS,
	HEARTBEAT_RETENTION_SECONDS,
} from "./retention";

const { ObjectId } = Schema.Types;

/** Heartbeat freshness: a server is live if its latest ping is < 180 s old. */
export const HEARTBEAT_LIVE_SECONDS = 180;

/* -------------------------------------------------------------------------- */
/* HeartbeatPing - legacy `heartbeat_ping` (status snapshots from the plugin). */
/* -------------------------------------------------------------------------- */
const heartbeatPingSchema = new Schema(
	{
		...legacyField, // id (ping_id)
		bots: { default: 0, min: 0, type: Number }, // bots
		connecting: { default: 0, min: 0, type: Number }, // connecting
		currentWave: { default: 0, min: 0, type: Number }, // current_wave (MvM)
		gameVersion: { default: "", type: String }, // game_version
		hostname: { default: "", type: String }, // hostname
		locked: { default: false, type: Boolean }, // locked
		map: { default: "", type: String }, // map
		mission: { default: "", type: String }, // mission (MvM)
		players: { default: 0, min: 0, type: Number }, // players
		pluginVersion: { default: "", type: String }, // plugin_version
		serverId: { ref: "GameServer", required: true, type: ObjectId }, // server_id
		slots: { default: 0, min: 0, type: Number }, // slots
		smVersion: { default: "", type: String }, // sm_version
		status: { default: "", type: String }, // status (free text from the plugin)
		time: { default: Date.now, required: true, type: Date }, // time
		totalWaves: { default: 0, min: 0, type: Number }, // total_waves
	},
	{ collection: "heartbeat_pings", versionKey: false }
);
heartbeatPingSchema.plugin(legacyPlugin);
heartbeatPingSchema.index({ serverId: 1, time: -1 });
heartbeatPingSchema.index(
	{ time: 1 },
	{ expireAfterSeconds: HEARTBEAT_RETENTION_SECONDS }
);

export const HeartbeatPingModel = defineModel(
	"HeartbeatPing",
	heartbeatPingSchema
);
export type HeartbeatPing = InferSchemaType<typeof heartbeatPingSchema>;

/* -------------------------------------------------------------------------- */
/* HeartbeatPlayer - legacy `heartbeat_players` (players present at a ping).   */
/* -------------------------------------------------------------------------- */
/** TF2 class ids used by the plugin (legacy `heartbeat_players.class`). */
export const HEARTBEAT_TF2_CLASSES: Readonly<Record<number, string>> = {
	1: "scout",
	2: "sniper",
	3: "soldier",
	4: "demoman",
	5: "medic",
	6: "heavy",
	7: "pyro",
	8: "spy",
	9: "engineer",
};

const heartbeatPlayerSchema = new Schema(
	{
		class: { default: 0, type: Number }, // class (1..9, see HEARTBEAT_TF2_CLASSES)
		pingId: { ref: "HeartbeatPing", required: true, type: ObjectId }, // ping_id
		serverId: { ref: "GameServer", type: ObjectId }, // new: denormalised from the ping
		sessionTime: { default: 0, min: 0, type: Number }, // sessiontime (seconds)
		steamId: { required: true, type: String }, // steamid (Steam3 → 64)
		team: { default: 0, type: Number }, // team (2 RED, 3 BLU, else spectator)
		time: { default: Date.now, type: Date }, // new: copy of the ping time (TTL)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "heartbeat_players", versionKey: false }
);
heartbeatPlayerSchema.index({ pingId: 1 });
heartbeatPlayerSchema.index({ steamId: 1, time: -1 });
heartbeatPlayerSchema.index(
	{ time: 1 },
	{ expireAfterSeconds: HEARTBEAT_RETENTION_SECONDS }
);

export const HeartbeatPlayerModel = defineModel(
	"HeartbeatPlayer",
	heartbeatPlayerSchema
);
export type HeartbeatPlayer = InferSchemaType<typeof heartbeatPlayerSchema>;

/* -------------------------------------------------------------------------- */
/* HeartbeatSeed - legacy `heartbeat_seed` ("looking for players" requests).   */
/* -------------------------------------------------------------------------- */
const heartbeatSeedSchema = new Schema(
	{
		...legacyField, // id
		broadcasted: { default: false, type: Boolean }, // broadcasted
		broadcastedAt: { type: Date }, // new
		createdAt: { default: Date.now, type: Date }, // time
		serverId: { ref: "GameServer", required: true, type: ObjectId }, // server_id
		steamId: { required: true, type: String }, // steamid (requester)
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "heartbeat_seeds", versionKey: false }
);
heartbeatSeedSchema.plugin(legacyPlugin);
heartbeatSeedSchema.index({ broadcasted: 1, createdAt: 1 });
heartbeatSeedSchema.index(
	{ createdAt: -1 },
	{ expireAfterSeconds: EPHEMERAL_RETENTION_SECONDS }
);

export const HeartbeatSeedModel = defineModel(
	"HeartbeatSeed",
	heartbeatSeedSchema
);
export type HeartbeatSeed = InferSchemaType<typeof heartbeatSeedSchema>;
