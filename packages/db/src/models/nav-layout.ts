// Sidebar layouts saved on the account (`/api/me/nav-layout`, shape in
// `@hype/contracts/nav-layout`): per player and surface ("web" for titan.tf,
// "launcher" for the desktop app), the order of each section's items and the
// ones they hid. No row = the default sidebar.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const navLayoutSectionSchema = new Schema(
	{
		hidden: { default: [], type: [String] },
		id: { required: true, type: String },
		order: { default: [], type: [String] },
	},
	{ _id: false }
);

/** One row per (userId, surface): a save replaces it, a reset deletes it. */
const navLayoutSchema = new Schema(
	{
		sections: { default: [], type: [navLayoutSectionSchema] },
		surface: { enum: ["web", "launcher"], required: true, type: String },
		updatedAt: { required: true, type: Date },
		userId: { ref: "User", required: true, type: ObjectId },
		version: { default: 1, type: Number },
	},
	{ collection: "nav_layouts", versionKey: false }
);
navLayoutSchema.index({ userId: 1, surface: 1 }, { unique: true });

export const NavLayoutModel = defineModel("NavLayout", navLayoutSchema);
export type NavLayoutDoc = InferSchemaType<typeof navLayoutSchema>;
