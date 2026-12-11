// FavoriteServer: new. A user's favourite game servers (+ seeding alerts).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

const favoriteServerSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		/** Last seeding alert sent for this (user, server), the debounce. */
		lastAlertAt: { type: Date },
		/** Push when the server starts seeding. */
		seedingAlerts: { default: true, type: Boolean },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "favorite_servers", versionKey: false }
);
favoriteServerSchema.index({ userId: 1, serverId: 1 }, { unique: true });
favoriteServerSchema.index({ serverId: 1, seedingAlerts: 1 });

export const FavoriteServerModel = defineModel(
	"FavoriteServer",
	favoriteServerSchema
);
export type FavoriteServer = InferSchemaType<typeof favoriteServerSchema>;
