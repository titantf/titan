// GameVersion: legacy `updates` (singleton id=1: the plugin build to deploy).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../../lib/legacy";
import { defineModel } from "../../lib/model";

const { ObjectId } = Schema.Types;

export const GAME_VERSION_KEY = "current";

const gameVersionSchema = new Schema(
	{
		...legacyField, // id (always 1)
		build: { default: 0, min: 0, type: Number }, // build
		buildName: { default: "", type: String }, // build_name
		commit: { default: "", type: String }, // commit
		key: { default: GAME_VERSION_KEY, type: String }, // new: singleton key
		major: { default: 0, min: 0, type: Number }, // major
		minor: { default: 0, min: 0, type: Number }, // minor
		required: { default: false, type: Boolean }, // required (true = forced update)
		revision: { default: 0, min: 0, type: Number }, // revision
		updatedBy: { ref: "User", type: ObjectId }, // new
	},
	{ collection: "game_versions", timestamps: true }
);
gameVersionSchema.plugin(legacyPlugin);
gameVersionSchema.index({ key: 1 }, { unique: true });

export const GameVersionModel = defineModel("GameVersion", gameVersionSchema);
export type GameVersion = InferSchemaType<typeof gameVersionSchema>;
