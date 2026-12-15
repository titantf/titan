// Outgoing player email (new, no legacy table). `email_outbox` holds one row
// per email the site decided to send (apps/server/src/services/email): the
// unique idempotency key makes a repeated trigger one email, and the sender
// job claims rows, renders them and hands them to useSend. `email_addresses`
// is the delivery state of a player's contact email (Profile.contactEmail):
// whether that exact address is verified, the pending code, and which mail
// categories the player turned off.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

export const EMAIL_OUTBOX_STATUSES = [
	"queued",
	"sending",
	"sent",
	"failed",
] as const;
export type EmailOutboxStatus = (typeof EMAIL_OUTBOX_STATUSES)[number];

const emailOutboxSchema = new Schema(
	{
		attempts: { default: 0, type: Number },
		/** Template data, validated by the template when the row is rendered. */
		data: { default: () => ({}), type: Mixed },
		/** Same key twice = one email (`receipt:<orderId>`). */
		idempotencyKey: { required: true, type: String, unique: true },
		kind: { required: true, type: String },
		lastError: { default: null, type: String },
		/** A claimed row whose lease ran out (crash mid-send) is claimed again. */
		lockedUntil: { default: null, type: Date },
		nextAttemptAt: { default: Date.now, type: Date },
		/** useSend's email id once accepted. */
		providerId: { default: null, type: String },
		sentAt: { default: null, type: Date },
		status: {
			default: "queued",
			enum: EMAIL_OUTBOX_STATUSES,
			required: true,
			type: String,
		},
		/** Recipient address, fixed when the row is queued. */
		to: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "email_outbox", timestamps: true }
);
emailOutboxSchema.index({ nextAttemptAt: 1, status: 1 });
emailOutboxSchema.index({ createdAt: -1, userId: 1 });

export const EmailOutboxModel = defineModel("EmailOutbox", emailOutboxSchema);
export type EmailOutbox = InferSchemaType<typeof emailOutboxSchema>;

const emailAddressSchema = new Schema(
	{
		/** Lower-case address the code was sent to / that was verified. */
		address: { default: "", type: String },
		/** Wrong codes entered for the pending code (it dies after 5). */
		codeAttempts: { default: 0, type: Number },
		codeExpiresAt: { default: null, type: Date },
		/** HMAC of the pending code, never the code itself. */
		codeHash: { default: null, select: false, type: String },
		codeSentAt: { default: null, type: Date },
		/** Optional categories the player turned off (account, recap, news). */
		optOut: { default: () => [], type: [String] },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
		/** Set when `address` was confirmed with a code; null when unconfirmed. */
		verifiedAt: { default: null, type: Date },
	},
	{ collection: "email_addresses", timestamps: true }
);

export const EmailAddressModel = defineModel(
	"EmailAddress",
	emailAddressSchema
);
export type EmailAddress = InferSchemaType<typeof emailAddressSchema>;
