// What the anti-cheat (StAC) saw a player do (#2911): one row per player and
// server until 6 hours pass without a detection, then the next one opens a
// new row. A row goes by itself a year after its last detection.
//
// Staff only, and never a reason for a ban by itself. Written only by
// apps/server/src/services/game/server-admin/anticheat-detections.ts, read by
// staff (apps/server/src/services/admin/anticheat-detections.ts).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;
const YEAR_SECONDS = 365 * 86_400;

const anticheatDetectionSchema = new Schema(
	{
		/** The kinds staff were told about. */
		alerted: { default: [], type: [String] },
		/** How often, by kind (ANTICHEAT_DETECTION_LABELS). */
		counts: { of: Number, required: true, type: Map },
		firstAt: { required: true, type: Date },
		/** Of `counts`: while the player's connection was bad. */
		lagging: { of: Number, required: true, type: Map },
		lastAt: { required: true, type: Date },
		/** The player's name in the game. */
		name: { default: "", type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		/** Its name then: servers get renamed and removed. */
		serverName: { required: true, type: String },
		steamId: { required: true, type: String },
		/** null: this Steam account never signed in on the site. */
		userId: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "anticheat_detections", versionKey: false }
);
anticheatDetectionSchema.index(
	{ steamId: 1, serverId: 1, firstAt: -1 },
	{ unique: true }
);
anticheatDetectionSchema.index({ userId: 1, lastAt: -1 });
anticheatDetectionSchema.index(
	{ lastAt: 1 },
	{ expireAfterSeconds: YEAR_SECONDS }
);

export const AnticheatDetectionModel = defineModel(
	"AnticheatDetection",
	anticheatDetectionSchema
);
export type AnticheatDetectionDoc = InferSchemaType<
	typeof anticheatDetectionSchema
>;
