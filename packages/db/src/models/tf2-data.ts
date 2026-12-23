// Work package: TF2 item data (`/api/tf2-data`, apps/server
// services/tf2/catalog, #1404).
//
// The item files the GitHub job reads out of the game. A publish writes one
// zipped document per file (far below MongoDB's 16 MB for each) and then
// moves the one `current` document to the new version, in one transaction, so
// every server replica sees all fourteen files of a version or none. No
// player's id is in any of these collections.
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const tf2DataFileSchema = new Schema(
	{
		/** `<version>/<file name>`. */
		_id: { maxlength: 200, required: true, type: String },
		/** The file's JSON, gzipped. */
		data: { required: true, type: Buffer },
	},
	{ collection: "tf2_data_files", versionKey: false }
);

const tf2DataStateSchema = new Schema(
	{
		/** Always `current`. */
		_id: { required: true, type: String },
		/** The game build the files were read from. */
		build: { min: 1, required: true, type: Number },
		files: {
			required: true,
			type: [
				{
					_id: false,
					/** Entries in it. */
					count: { min: 0, required: true, type: Number },
					name: { required: true, type: String },
					/** Of the JSON, before zipping. */
					sha256: { required: true, type: String },
				},
			],
		},
		/** Ids gone from the game, still served from older data, by list. */
		kept: {
			required: true,
			type: [
				{
					_id: false,
					ids: { required: true, type: [String] },
					list: { required: true, type: String },
				},
			],
		},
		publishedAt: { required: true, type: Date },
		version: { required: true, type: String },
		/** Versions whose files are still stored, newest first. */
		versions: { required: true, type: [String] },
	},
	{ collection: "tf2_data_state", versionKey: false }
);

/** One row per item picture in the media bucket's tf2/ folder. */
const tf2DataPictureSchema = new Schema(
	{
		/** Its path below tf2/. */
		_id: { maxlength: 200, required: true, type: String },
		bytes: { min: 1, required: true, type: Number },
		storedAt: { required: true, type: Date },
		type: { enum: ["image/png", "image/webp"], required: true, type: String },
	},
	{ collection: "tf2_data_pictures", versionKey: false }
);

export const Tf2DataFileModel = defineModel("Tf2DataFile", tf2DataFileSchema);
export const Tf2DataStateModel = defineModel(
	"Tf2DataState",
	tf2DataStateSchema
);
export const Tf2DataPictureModel = defineModel(
	"Tf2DataPicture",
	tf2DataPictureSchema
);
