// Staff applications (legacy `application`) and player support for them.
// Re-exported by ./support.ts (the support work package owns both files).
//
// StaffApplication is a thin index over the application's support ticket.
// New rows also carry the public pitch and the support window, so players can
// back a candidate on /apply/candidates. Legacy rows have neither and never
// show on the board.
//
// StaffApplicationVote: one row per player and application. `support` is
// public (name + optional note); `concern` is private to staff.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { ticketIndexFields } from "./support-ticket-index";

const { ObjectId } = Schema.Types;

const staffApplicationSchema = new Schema(
	{
		...ticketIndexFields,
		/** On the public candidate board (the applicant opts in on the form). */
		listed: { default: false, type: Boolean },
		/** Public campaign statement shown to players. Never the private answers. */
		pitch: { default: "", trim: true, type: String },
		position: {
			default: "moderator",
			// STAFF_POSITIONS of @hype/contracts/staff-applications.
			enum: ["moderator", "admin", "hero"],
			type: String,
		}, // derived from type
		/** Players can add support until this time (new rows only). */
		supportClosesAt: { type: Date },
		/** Counted supporters (denormalized; recounted on every vote change). */
		supporters: { default: 0, min: 0, type: Number },
	},
	{ collection: "staff_applications", versionKey: false }
);
staffApplicationSchema.plugin(legacyPlugin);
staffApplicationSchema.index({ userId: 1, _id: -1 });
staffApplicationSchema.index(
	{ listed: 1, position: 1, supportClosesAt: -1 },
	{ partialFilterExpression: { listed: true } }
);

export const StaffApplicationModel = defineModel(
	"StaffApplication",
	staffApplicationSchema
);
export type StaffApplication = InferSchemaType<typeof staffApplicationSchema>;

export const STAFF_APPLICATION_VOTE_KINDS = ["support", "concern"] as const;
export type StaffApplicationVoteKind =
	(typeof STAFF_APPLICATION_VOTE_KINDS)[number];

const staffApplicationVoteSchema = new Schema(
	{
		applicationId: {
			ref: "StaffApplication",
			required: true,
			type: ObjectId,
		},
		createdAt: { default: Date.now, type: Date },
		kind: { enum: STAFF_APPLICATION_VOTE_KINDS, required: true, type: String },
		/** Support: optional public note. Concern: the private reason (required). */
		note: { default: "", trim: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "staff_application_votes", versionKey: false }
);
staffApplicationVoteSchema.index(
	{ applicationId: 1, userId: 1 },
	{ unique: true }
);
staffApplicationVoteSchema.index({ applicationId: 1, kind: 1, _id: -1 });
staffApplicationVoteSchema.index({ userId: 1, kind: 1 });

export const StaffApplicationVoteModel = defineModel(
	"StaffApplicationVote",
	staffApplicationVoteSchema
);
export type StaffApplicationVote = InferSchemaType<
	typeof staffApplicationVoteSchema
>;
