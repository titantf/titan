// Shared fields of the thin index rows over support tickets (Report,
// StaffApplication, SponsorshipRequest). Not in the models barrel.
import { Schema } from "mongoose";

import { legacyField } from "../lib/legacy";

const { ObjectId } = Schema.Types;

export const ticketIndexFields = {
	...legacyField, // id
	createdAt: { default: Date.now, type: Date }, // date
	steamId: { type: String }, // steamid, denormalized
	ticketId: { ref: "SupportTicket", required: true, type: ObjectId }, // ticket
	type: { required: true, trim: true, type: String }, // type (display string)
	userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
};
