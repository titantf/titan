// Auto seed (titantf/titan#1691): one row per account that asked for it, with
// its place on a server, its last moves and who asks (the launcher or the
// game). The rules are in apps/server/src/services/servers/auto-seed.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const autoSeedSchema = new Schema(
	{
		/** Last question; the account counts as an Auto seed player for 10 minutes after it. */
		askedAt: { default: null, type: Date },
		/** The server the player was on at the last question. */
		currentServerId: { default: null, ref: "GameServer", type: ObjectId },
		/** Last question of the launcher; the game leaves the account alone for 10 minutes after it. */
		launcherAt: { default: null, type: Date },
		/** Moves of the last hour, oldest first (the last one is always kept). */
		// `[Date]` would be typed as subdocuments, `[{ type: Date }]` as Date[].
		moves: { default: [], type: [{ type: Date }] },
		reservedAt: { default: null, type: Date },
		/** A place on `targetServerId` is kept until then; null once they arrived. */
		reservedUntil: { default: null, type: Date },
		/** Where the last move went. */
		targetServerId: { default: null, ref: "GameServer", type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "auto_seeds", timestamps: true }
);
autoSeedSchema.index({ userId: 1 }, { unique: true });
autoSeedSchema.index({ targetServerId: 1, reservedUntil: 1 });
autoSeedSchema.index({ currentServerId: 1, askedAt: 1 });
autoSeedSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 86_400 });

/**
 * One row per server that got an Auto seed player. Everyone who takes a place
 * there writes it first, so they take their turn (titantf/titan#3907).
 */
const autoSeedTurnSchema = new Schema(
	{
		/** The server. */
		_id: { ref: "GameServer", type: ObjectId },
		/** Goes up with every question for a place; nothing reads it. */
		turn: { default: 0, type: Number },
	},
	{ collection: "auto_seed_turns" }
);

export const AutoSeedTurnModel = defineModel(
	"AutoSeedTurn",
	autoSeedTurnSchema
);
export const AutoSeedModel = defineModel("AutoSeed", autoSeedSchema);
export type AutoSeed = InferSchemaType<typeof autoSeedSchema>;
