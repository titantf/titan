// Work package: support (submissions)
//
// Reports and sponsorship requests: thin indexes over support tickets (legacy
// `report`, `sponsorship`; mapped in `supportLegacyTableMap` in ./support).
// Staff applications, the third such index, live in ./staff-applications. A
// sponsorship request also carries the YouTube channel handle and the staff
// approval that sets the creator tag.
import { SPONSORSHIP_STATUSES } from "@hype/contracts/creator-limits";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { ticketIndexFields } from "./support-ticket-index";

const { ObjectId } = Schema.Types;

const supportReportSchema = new Schema(
	{
		...ticketIndexFields,
		kind: { default: "player", enum: ["player", "bug"], type: String }, // derived from type
	},
	{ collection: "support_reports", versionKey: false }
);
supportReportSchema.plugin(legacyPlugin);
supportReportSchema.index({ userId: 1, _id: -1 });

export const SupportReportModel = defineModel(
	"SupportReport",
	supportReportSchema
);
export type SupportReport = InferSchemaType<typeof supportReportSchema>;

const sponsorshipRequestSchema = new Schema(
	{
		...ticketIndexFields,
		approvedAt: { default: null, type: Date },
		/** Staff user who approved it (and set the creator tag). */
		approvedBy: { default: null, ref: "User", type: ObjectId },
		link: { trim: true, type: String }, // parsed from type "YouTube Sponsorship (<link>)"
		platform: { default: "youtube", enum: ["youtube"], type: String },
		/** Legacy rows have none and read as "pending". */
		status: { default: "pending", enum: SPONSORSHIP_STATUSES, type: String },
		/** YouTube channel handle given with the request (empty on legacy rows). */
		youtubeHandle: { default: "", trim: true, type: String },
	},
	{ collection: "sponsorship_requests", versionKey: false }
);
sponsorshipRequestSchema.plugin(legacyPlugin);
sponsorshipRequestSchema.index({ userId: 1, _id: -1 });
sponsorshipRequestSchema.index(
	{ link: 1 },
	{ partialFilterExpression: { link: { $gt: "" } } }
);

export const SponsorshipRequestModel = defineModel(
	"SponsorshipRequest",
	sponsorshipRequestSchema
);
export type SponsorshipRequest = InferSchemaType<
	typeof sponsorshipRequestSchema
>;
