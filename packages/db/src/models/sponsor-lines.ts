// Sponsor lines (titantf/titan#99, #953): the labelled ad line in the game
// chat and on the website's chat page. Nothing is deleted: a line staff take
// down stays here with who did it and why.
import {
	SPONSOR_LINE_LIMITS,
	SPONSOR_LINE_STATUSES,
	SPONSOR_SURFACES,
} from "@hype/contracts/sponsor-lines";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const sponsorLineSchema = new Schema(
	{
		approvedAt: { default: null, type: Date },
		approvedById: { default: null, ref: "User", type: ObjectId },
		createdById: { ref: "User", required: true, type: ObjectId },
		/** The first moment after the booking. */
		endsAt: { required: true, type: Date },
		href: {
			maxlength: SPONSOR_LINE_LIMITS.href,
			required: true,
			type: String,
		},
		/** For staff only: who asked for it. */
		note: { default: "", maxlength: SPONSOR_LINE_LIMITS.note, type: String },
		/** For staff only: what was agreed and how it is paid. */
		price: {
			maxlength: SPONSOR_LINE_LIMITS.price,
			required: true,
			type: String,
		},
		removedAt: { default: null, type: Date },
		removedById: { default: null, ref: "User", type: ObjectId },
		removedReason: { default: "", type: String },
		/** Goes up with every change; an approval names the one it is for. */
		revision: { default: 1, type: Number },
		sponsor: {
			maxlength: SPONSOR_LINE_LIMITS.sponsor,
			required: true,
			trim: true,
			type: String,
		},
		startsAt: { required: true, type: Date },
		status: {
			default: "pending",
			enum: SPONSOR_LINE_STATUSES,
			required: true,
			type: String,
		},
		surfaces: {
			required: true,
			type: [{ enum: SPONSOR_SURFACES, type: String }],
		},
		text: {
			maxlength: SPONSOR_LINE_LIMITS.text,
			required: true,
			trim: true,
			type: String,
		},
	},
	{ collection: "sponsor_lines", timestamps: true }
);
sponsorLineSchema.index({ endsAt: 1, status: 1 });
sponsorLineSchema.index({ createdAt: -1 });

export const SponsorLineModel = defineModel("SponsorLine", sponsorLineSchema);
