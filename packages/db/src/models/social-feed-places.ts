// Where a player stopped reading each list of the feed (#6991,
// `GET/PUT /api/social/feed/places`, shape in `@hype/contracts/feed-places`).
// One row per player, gone 30 days after the last one was saved.
import { FEED_PLACE_DAYS } from "@hype/contracts/feed-places";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const time = { required: true, type: Date } as const;
const place = {
	default: undefined,
	type: new Schema({ savedAt: time, seen: time, stop: time }, { _id: false }),
};

const feedPlacesSchema = new Schema(
	{
		all: place,
		following: place,
		guild: place,
		news: place,
		updatedAt: time,
		userId: { ref: "User", required: true, type: ObjectId },
		users: place,
	},
	{ collection: "social_feed_places", versionKey: false }
);
feedPlacesSchema.index({ userId: 1 }, { unique: true });
feedPlacesSchema.index(
	{ updatedAt: 1 },
	{ expireAfterSeconds: FEED_PLACE_DAYS * 86_400 }
);

export const FeedPlacesModel = defineModel("FeedPlaces", feedPlacesSchema);
export type FeedPlacesDoc = InferSchemaType<typeof feedPlacesSchema>;
