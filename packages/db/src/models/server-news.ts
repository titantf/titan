// Work package: servers
//
// ServerNews — legacy `news` (the in-game news feed). Re-exported by
// ./servers, where the rest of the package's models live; kept in its own file
// because that file is at its length limit.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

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
// What the game shows now (startsAt <= now < endsAt), and the staff list
// sorted by what ends soonest.
serverNewsSchema.index({ endsAt: -1, startsAt: -1 });
// Staff list sorted by start: the newest first, or what starts next first.
serverNewsSchema.index({ startsAt: -1, _id: -1 });

export const ServerNewsModel = defineModel("ServerNews", serverNewsSchema);
export type ServerNews = InferSchemaType<typeof serverNewsSchema>;
