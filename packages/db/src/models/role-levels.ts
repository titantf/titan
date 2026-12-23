// Role levels staff set by hand (#1431), one row per player and role with
// levels (@hype/contracts/role-levels): the least level the player has there,
// whatever the automatic count says. The count itself is never stored. Written
// only by apps/server/src/services/titles/role-levels-admin.ts, which also
// writes the staff log; taking the level away deletes the row.
import { LEVEL_ROLES, ROLE_LEVEL_MAX } from "@hype/contracts/role-levels";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const roleLevelSchema = new Schema(
	{
		level: { max: ROLE_LEVEL_MAX, min: 1, required: true, type: Number },
		/** Why staff set it; staff only. */
		reason: { required: true, type: String },
		role: { enum: LEVEL_ROLES, required: true, type: String },
		setAt: { required: true, type: Date },
		setBy: { ref: "User", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "role_levels", versionKey: false }
);
roleLevelSchema.index({ userId: 1, role: 1 }, { unique: true });
// The title sync reads every player of a role.
roleLevelSchema.index({ role: 1 });

export const RoleLevelModel = defineModel("RoleLevel", roleLevelSchema);
export type RoleLevel = InferSchemaType<typeof roleLevelSchema>;
