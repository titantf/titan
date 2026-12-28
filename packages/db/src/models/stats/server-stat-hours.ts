// ServerStatHour: new. The hourly rollup of the `server_stats` player-count
// samples (one row per server address, UTC hour and map), kept for good.
// Raw samples are kept for RAW_SAMPLE_DAYS, then deleted once their hour is
// rolled up here (apps/server/src/services/stats/sample-rollup.ts), the usual
// downsampling of metrics: raw for recent detail, hourly sums and maxima for
// history. Event logs (joins, leaves, chat, notifications) are never rolled up.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

const serverStatHourSchema = new Schema(
	{
		/** Most bots in one sample. */
		botsMax: { default: 0, type: Number },
		/** Sum of `bots` over the hour's samples. */
		botsSum: { default: 0, type: Number },
		/** UTC hour start. */
		hour: { required: true, type: Date },
		/** Most `players - bots` in one sample (may be < 0 on bad rows, like the raw rows). */
		humansMax: { default: 0, type: Number },
		/** Sum of max(0, players - bots): the player-seconds source (× the slot). */
		humansPosSum: { default: 0, type: Number },
		/** Sum of `players - bots` (averages: humansSum / n). */
		humansSum: { default: 0, type: Number },
		ip: { required: true, type: String },
		map: { default: "", type: String },
		/** Samples rolled into this row. */
		n: { required: true, type: Number },
		playersMax: { default: 0, type: Number },
		playersSum: { default: 0, type: Number },
		serverId: { ref: "GameServer", type: ObjectId },
	},
	{ collection: "server_stat_hours", versionKey: false }
);
serverStatHourSchema.index({ ip: 1, hour: 1, map: 1 }, { unique: true });
serverStatHourSchema.index({ map: 1, hour: 1 });
serverStatHourSchema.index({ hour: 1 });
// The addresses a server has had (its chart goes on when it moves).
serverStatHourSchema.index({ serverId: 1, ip: 1, hour: -1 });

export const ServerStatHourModel = defineModel(
	"ServerStatHour",
	serverStatHourSchema
);
export type ServerStatHour = InferSchemaType<typeof serverStatHourSchema>;
