// Work package: content (Titan Desktop)
//
// Custom content packs (materials, models, sounds, maps) that the game
// servers serve via FastDL. Titan Desktop downloads them ahead of time into
// `tf/custom/titan-<key>/`. One document per pack holds the *current*
// manifest; publishing replaces it (the desktop client diffs by sha256, so
// only changed files are re-downloaded).
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

/** Pack keys become folder names (`titan-<key>`): lowercase slug only. */
export const CONTENT_PACK_KEY_RE = /^[a-z0-9][a-z0-9-]{0,47}$/u;

const contentFileSchema = new Schema(
	{
		/** Path relative to the pack root, forward slashes (e.g. `materials/x.vtf`). */
		path: { required: true, type: String },
		/** Lowercase hex sha256 of the file contents. */
		sha256: { required: true, type: String },
		size: { min: 0, required: true, type: Number },
		/** Absolute download URL (CDN / FastDL). */
		url: { required: true, type: String },
	},
	{ _id: false }
);

const contentPackSchema = new Schema(
	{
		description: { default: "", type: String },
		fileCount: { default: 0, min: 0, type: Number },
		files: { default: [], type: [contentFileSchema] },
		key: {
			index: { unique: true },
			match: CONTENT_PACK_KEY_RE,
			required: true,
			type: String,
		},
		name: { required: true, trim: true, type: String },
		/** Draft packs are hidden from the public API. */
		published: { default: true, type: Boolean },
		publishedAt: { default: Date.now, type: Date },
		/** Optional ordering in the client (ascending). */
		sort: { default: 0, type: Number },
		totalSize: { default: 0, min: 0, type: Number },
		/** sha256 of the served manifest JSON — the manifest's strong ETag. */
		manifestHash: { type: String },
		/** sha256 over the sorted `path\0sha256\0size` list (version identity). */
		treeHash: { required: true, type: String },
		version: { required: true, type: String },
	},
	{ timestamps: true }
);

export type ContentPack = InferSchemaType<typeof contentPackSchema>;
export type ContentFile = InferSchemaType<typeof contentFileSchema>;
export const ContentPackModel = defineModel("ContentPack", contentPackSchema);
