// When a player last looked at each part of the site (`/api/me/news`, #1559):
// what came after it is what the counters in the sidebar call new. One row per
// account, so "seen" is the same on every device. No row = nothing opened yet.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const sectionSeenSchema = new Schema(
	{
		/** The sections whose counter the player turned off. */
		off: { default: [], type: [String] },
		/** Section id (@hype/contracts/whats-new) to the time it was last seen. */
		seen: { of: Date, type: Map },
		updatedAt: { required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "section_seens", versionKey: false }
);

export const SectionSeenModel = defineModel("SectionSeen", sectionSeenSchema);
export type SectionSeenDoc = InferSchemaType<typeof sectionSeenSchema>;
