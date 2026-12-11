// What the servers show players in game: legacy `news` (news feed) and
// `commands` (chat command reference).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* ServerNews - legacy `news` (in-game news feed).                             */
/* -------------------------------------------------------------------------- */
/** Valve menu restriction (legacy admin note). */
export const SERVER_NEWS_MAX_LENGTH = 256;

const serverNewsSchema = new Schema(
	{
		...legacyField, // id
		body: { default: "", maxlength: 4096, type: String }, // description (plain text, manual line breaks)
		createdBy: { ref: "User", type: ObjectId }, // new
		endsAt: { required: true, type: Date }, // expire
		link: { default: "", type: String }, // link
		startsAt: { required: true, type: Date }, // date
		title: { maxlength: 256, required: true, type: String }, // message
	},
	{ collection: "server_news", timestamps: true }
);
serverNewsSchema.plugin(legacyPlugin);
serverNewsSchema.index({ endsAt: -1, startsAt: -1 });

export const ServerNewsModel = defineModel("ServerNews", serverNewsSchema);
export type ServerNews = InferSchemaType<typeof serverNewsSchema>;

/* -------------------------------------------------------------------------- */
/* ServerCommand - legacy `commands` (in-game chat command reference).         */
/* -------------------------------------------------------------------------- */
const serverCommandSchema = new Schema(
	{
		alias: { default: "", maxlength: 256, trim: true, type: String }, // alias
		category: {
			default: "Miscellaneous",
			maxlength: 64,
			trim: true,
			type: String,
		}, // type
		command: { maxlength: 128, required: true, trim: true, type: String }, // command
		description: { default: "", maxlength: 2000, type: String }, // description (plain text)
	},
	{ collection: "server_commands", timestamps: true }
);
serverCommandSchema.index({ category: 1, command: 1 });

export const ServerCommandModel = defineModel(
	"ServerCommand",
	serverCommandSchema
);
export type ServerCommand = InferSchemaType<typeof serverCommandSchema>;
