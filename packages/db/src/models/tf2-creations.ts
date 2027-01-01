// TF2 creations (party.tf tools folded into titan.tf): saved loadouts, shared
// presets and MvM missions of every user in one collection, plus who saved which.
// Collections carry a `tf2_` prefix so nothing is confused with titan's own
// loadouts, inventory or market.
//
// The payload shape is owned by the zod contracts in
// `@hype/contracts/tf2-creations` and is validated before it reaches the
// database, so it is stored as a plain document here instead of being
// restated as a Mongoose schema.
import {
	CREATION_KINDS,
	VISIBILITIES,
} from "@hype/contracts/tf2-creations/common";
import { type InferSchemaType, Schema, type Types } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

const tf2CreationSchema = new Schema(
	{
		/**
		 * The working copy of a class on the loadout page (#2031): what it wears
		 * and nobody saved yet. It is in no list and counts for no limit until it
		 * is saved. Unset on a loadout from before this.
		 */
		draft: Boolean,
		/** The creation this one was copied from; null for an original. */
		forkedFrom: { default: null, ref: "Tf2Creation", type: ObjectId },
		kind: { enum: CREATION_KINDS, required: true, type: String },
		/** A draft no class wears any more: the owner finds it in their list. */
		listed: Boolean,
		name: { required: true, type: String },
		payload: { required: true, type: Mixed },
		saveCount: { default: 0, min: 0, required: true, type: Number },
		/** Share slug: 10 random base62 characters. */
		slug: { required: true, type: String },
		/** A draft that is still the copy of somebody else's loadout, as it was worn. */
		untouched: Boolean,
		/** The owner. */
		userId: { ref: "User", required: true, type: ObjectId },
		visibility: { enum: VISIBILITIES, required: true, type: String },
	},
	{ collection: "tf2_creations", minimize: false, timestamps: true }
);
// Index keys are ordered: equality fields first, then the sort, then `_id`
// (every cursor sort ends in `_id`).
tf2CreationSchema.index({ slug: 1 }, { unique: true });
// List mine (last edited first) and the per-owner quota count.
tf2CreationSchema.index({ kind: 1, userId: 1, updatedAt: -1, _id: -1 });
// Browse public creations: newest and most saved, unfiltered, by class
// (loadouts, scenes) and by tag (HUDs, a multikey index over the tag list).
tf2CreationSchema.index({ kind: 1, visibility: 1, createdAt: -1, _id: -1 });
tf2CreationSchema.index({ kind: 1, visibility: 1, saveCount: -1, _id: -1 });
tf2CreationSchema.index({
	kind: 1,
	visibility: 1,
	"payload.class": 1,
	createdAt: -1,
	_id: -1,
});
tf2CreationSchema.index({
	kind: 1,
	visibility: 1,
	"payload.class": 1,
	saveCount: -1,
	_id: -1,
});
tf2CreationSchema.index({
	kind: 1,
	visibility: 1,
	"payload.tags": 1,
	createdAt: -1,
	_id: -1,
});
tf2CreationSchema.index({
	kind: 1,
	visibility: 1,
	"payload.tags": 1,
	saveCount: -1,
	_id: -1,
});

export const Tf2CreationModel = defineModel("Tf2Creation", tf2CreationSchema);
export type Tf2Creation = InferSchemaType<typeof tf2CreationSchema>;
/** A stored creation as `.lean()` reads it. */
export type Tf2CreationRecord = Tf2Creation & { _id: Types.ObjectId };

/** One user's save of another creation (their saved list). */
const tf2CreationSaveSchema = new Schema(
	{
		creationId: { ref: "Tf2Creation", required: true, type: ObjectId },
		kind: { enum: CREATION_KINDS, required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{
		collection: "tf2_creation_saves",
		timestamps: { createdAt: true, updatedAt: false },
	}
);
// One save per user and creation; also serves "drop every save of it".
tf2CreationSaveSchema.index({ creationId: 1, userId: 1 }, { unique: true });
// The saved list (last saved first) and the per-kind cap count.
tf2CreationSaveSchema.index({ userId: 1, kind: 1, createdAt: -1, _id: -1 });

export const Tf2CreationSaveModel = defineModel(
	"Tf2CreationSave",
	tf2CreationSaveSchema
);
export type Tf2CreationSave = InferSchemaType<typeof tf2CreationSaveSchema>;
