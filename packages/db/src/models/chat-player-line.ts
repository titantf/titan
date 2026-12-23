import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

/* -------------------------------------------------------------------------- */
/* ChatPlayerLine: "Kiwi joined / left / moved to" of the public servers, as a */
/* system line in Global, in the servers' own channels and in the chat of the  */
/* other game servers (titantf/titan#1569). Written once it is known what      */
/* happened (a hop is one line), several players of one server share a line.   */
/* Not a chat message; rows delete themselves (TTL). New; no legacy table.     */
/* -------------------------------------------------------------------------- */
/** Seconds a player line lives before MongoDB's TTL monitor removes it. */
export const CHAT_PLAYER_LINE_TTL_SECONDS = 90 * 24 * 60 * 60;

/** Subdocuments, so an account deletion finds and clears the player. */
const linePlayerSchema = new Schema(
	{ steamId: { required: true, type: String } },
	{ _id: false }
);

const chatPlayerLineSchema = new Schema(
	{
		/** When the line was written (its place between the messages). */
		at: { required: true, type: Date },
		/** Server "ip:port" joined, left or moved to (as `ChatMessage.channel`). */
		channel: { required: true, trim: true, type: String },
		/** A hop: the server the players came from. */
		fromChannel: { trim: true, type: String },
		fromServerName: { type: String },
		kind: { enum: ["join", "leave", "hop"], required: true, type: String },
		/** The players of the line; more than one is a combined line. */
		players: { required: true, type: [linePlayerSchema] },
		/** The other game servers print it too (within the network's limit). */
		relayed: { default: false, type: Boolean },
		/** Display name of the server at the time. */
		serverName: { default: "", type: String },
	},
	{ collection: "chat_player_lines", versionKey: false }
);
chatPlayerLineSchema.index({ channel: 1, at: -1 });
chatPlayerLineSchema.index(
	{ fromChannel: 1, at: -1 },
	{ partialFilterExpression: { fromChannel: { $exists: true } } }
);
// A player's newest line: did the chat say they left?
chatPlayerLineSchema.index({ "players.steamId": 1, at: -1 });
// Global's history, and the TTL.
chatPlayerLineSchema.index(
	{ at: 1 },
	{ expireAfterSeconds: CHAT_PLAYER_LINE_TTL_SECONDS }
);

export const ChatPlayerLineModel = defineModel(
	"ChatPlayerLine",
	chatPlayerLineSchema
);
export type ChatPlayerLine = InferSchemaType<typeof chatPlayerLineSchema>;
