// Player-count history: legacy `server_stat` samples and their daily peaks.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* ServerStat - legacy `server_stat` (player-count samples for charts).        */
/* -------------------------------------------------------------------------- */
/** `ip` of the network-wide aggregate row (legacy wrote 'all', older rows 'All'). */
export const SERVER_STAT_ALL = "all";

const serverStatSchema = new Schema(
	{
		bots: { default: 0, min: 0, type: Number }, // bots
		date: { required: true, type: Date }, // date
		ip: { required: true, type: String }, // ip ("host:port" or "all")
		map: { default: "", type: String }, // map
		name: { default: "", type: String }, // name ("<country> - <hostname>" or "all")
		players: { default: 0, min: 0, type: Number }, // players
		serverId: { ref: "GameServer", type: ObjectId }, // new
	},
	{ collection: "server_stats", versionKey: false }
);
// One sample per server per bucket → the sampling job is idempotent.
serverStatSchema.index({ ip: 1, date: -1 }, { unique: true });
serverStatSchema.index({ date: -1 });
serverStatSchema.index({ map: 1, date: -1 });
// The addresses a server has had (its chart goes on when it moves).
serverStatSchema.index({ serverId: 1, ip: 1, date: -1 });

export const ServerStatModel = defineModel("ServerStat", serverStatSchema);
export type ServerStat = InferSchemaType<typeof serverStatSchema>;

/* -------------------------------------------------------------------------- */
/* ServerStatDaily - new: per-day peak rollup of `server_stat` (UTC days).     */
/* -------------------------------------------------------------------------- */
// Written by the live rollup (apps/server services/servers/stats.ts) and, for
// the legacy years whose samples are not kept, by the importer (run B). Both
// only raise a stored day ($max), never lower it.
const serverStatDailySchema = new Schema(
	{
		/** MAX(bots) over the day's samples (the /stats daily series). */
		bots: { default: 0, type: Number },
		/** UTC day, "YYYY-MM-DD". */
		day: { required: true, type: String },
		ip: { required: true, type: String },
		/** MAX(players - bots) over the day's samples (may be < 0 on bad rows). */
		peak: { default: 0, type: Number },
	},
	{ collection: "server_stat_daily", versionKey: false }
);
serverStatDailySchema.index({ ip: 1, day: 1 }, { unique: true });

export const ServerStatDailyModel = defineModel(
	"ServerStatDaily",
	serverStatDailySchema
);
export type ServerStatDaily = InferSchemaType<typeof serverStatDailySchema>;
