// One line of a party's chat (titantf/titan#2202): a message, or something
// that happened in the party. Kept for a day; the party's end clears it too.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const KEPT_SECONDS = 24 * 60 * 60;

const partyMessageSchema = new Schema(
	{
		at: { required: true, type: Date },
		kind: {
			enum: ["join", "lead", "leave", "pick", "remove", "text"],
			required: true,
			type: String,
		},
		partyId: { ref: "Party", required: true, type: ObjectId },
		/** Who wrote it, or who it is about. */
		steamId: { required: true, type: String },
		/** The message; for "pick" what the party plays now. */
		text: { default: "", type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "party_messages", timestamps: false, versionKey: false }
);
partyMessageSchema.index({ partyId: 1, at: -1 });
partyMessageSchema.index({ userId: 1 });
partyMessageSchema.index({ at: 1 }, { expireAfterSeconds: KEPT_SECONDS });

export const PartyMessageModel = defineModel(
	"PartyMessage",
	partyMessageSchema
);
export type PartyMessage = InferSchemaType<typeof partyMessageSchema>;
