// Which Titan content packs a player has turned on, as their launcher last
// reported them (`PUT /api/core/launcher-packs`, #1442). One row per player;
// a new report replaces the old one. Pack keys and versions only: never a
// path, a file list or anything else about the PC.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";
import { CONTENT_PACK_KEY_RE } from "./content";

const { ObjectId } = Schema.Types;

const reportedPackSchema = new Schema(
	{
		key: { match: CONTENT_PACK_KEY_RE, required: true, type: String },
		version: { maxlength: 40, required: true, type: String },
	},
	{ _id: false }
);

const launcherPacksSchema = new Schema(
	{
		packs: { default: [], type: [reportedPackSchema] },
		/** When the API got the report (never the PC's clock). */
		reportedAt: { required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "launcher_packs", versionKey: false }
);
launcherPacksSchema.index({ userId: 1 }, { unique: true });

export const LauncherPacksModel = defineModel(
	"LauncherPacks",
	launcherPacksSchema
);
export type LauncherPacks = InferSchemaType<typeof launcherPacksSchema>;
