import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/**
 * The boost level a server was last seen at (titantf/titan#6311), so that a new
 * level is told to its boosters once. The level itself is worked out from the
 * boosts on every read; nothing shows or pays by this row.
 */
const serverBoostLevelSchema = new Schema(
	{
		changedAt: { required: true, type: Date },
		level: { max: 3, min: 0, required: true, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
	},
	{ collection: "server_boost_levels", versionKey: false }
);
serverBoostLevelSchema.index({ serverId: 1 }, { unique: true });

export const ServerBoostLevelModel = defineModel(
	"ServerBoostLevel",
	serverBoostLevelSchema
);
export type ServerBoostLevelRow = InferSchemaType<
	typeof serverBoostLevelSchema
>;
