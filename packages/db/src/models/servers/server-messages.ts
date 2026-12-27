// Messages staff sent to the game servers from the live console
// (titantf/titan#2906). Each server's part is a command in `rcon_commands`;
// this row keeps them together, and names the servers that were off.
import { SERVER_MESSAGE_SHOWS } from "@hype/contracts/server-messages";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/** A little shorter than its commands are kept (`EPHEMERAL_RETENTION_SECONDS`). */
const KEEP_SECONDS = 28 * 86_400;

const target = new Schema(
	{
		/** Null: the server was off, so nothing was sent to it. */
		commandId: { default: null, ref: "RconCommand", type: ObjectId },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
	},
	{ _id: false }
);

const serverMessageSchema = new Schema(
	{
		at: { default: Date.now, type: Date },
		/** Name of the staff member, as it was then. */
		by: { default: "", type: String },
		servers: { default: [], type: [target] },
		show: { enum: SERVER_MESSAGE_SHOWS, required: true, type: String },
		text: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "server_messages", versionKey: false }
);
serverMessageSchema.index({ at: -1 }, { expireAfterSeconds: KEEP_SECONDS });

export const ServerMessageModel = defineModel(
	"ServerMessage",
	serverMessageSchema
);
export type ServerMessageRow = InferSchemaType<typeof serverMessageSchema>;
