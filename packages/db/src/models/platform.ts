import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

/* -------------------------------------------------------------------------- */
/* Cross-cutting platform models (not owned by a work package).              */
/* -------------------------------------------------------------------------- */

/** Records live this long; a key can be replayed for 24h after first use. */
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export const IDEMPOTENCY_STATES = ["pending", "committed", "done"] as const;
export type IdempotencyState = (typeof IDEMPOTENCY_STATES)[number];

/**
 * IdempotencyRecord — one row per (subject, scope, key) written by the
 * `idempotent()` middleware (apps/server/src/lib/idempotency.ts).
 * - `subject`: `u:<userId>` (or `anon`), so keys never collide across users.
 * - `scope`: `METHOD /route/pattern` (or an explicit scope name).
 * - `requestHash`: sha256 of method, path, query and body; a different
 *   payload under the same key is rejected.
 * - `state`: `pending` while the first request runs (insert-first lock);
 *   `committed` once a transaction of the handler committed — written
 *   *inside* that transaction, so the record and the mutation commit or abort
 *   together (a retry never runs the mutation again, even when the response
 *   was lost); `done` with the stored response afterwards.
 * - `owner`: lease token of the worker running the request (`<boot>:<uuid>`).
 *   A takeover writes a new token, which fences the old worker: its
 *   transaction's "committed" write no longer matches and aborts.
 * - `lockedUntil`: lease of a pending record; an expired lease (crashed
 *   worker) may be taken over by a retry.
 */
const idempotencyRecordSchema = new Schema(
	{
		body: { type: String },
		committedAt: { type: Date },
		completedAt: { type: Date },
		contentType: { type: String },
		expiresAt: { required: true, type: Date },
		key: { required: true, type: String },
		lockedUntil: { required: true, type: Date },
		owner: { type: String },
		requestHash: { required: true, type: String },
		scope: { required: true, type: String },
		state: {
			default: "pending",
			enum: IDEMPOTENCY_STATES,
			required: true,
			type: String,
		},
		status: { type: Number },
		subject: { required: true, type: String },
	},
	{
		collection: "idempotency_records",
		timestamps: { createdAt: true, updatedAt: false },
		versionKey: false,
	}
);
idempotencyRecordSchema.index(
	{ subject: 1, scope: 1, key: 1 },
	{ name: "subject_scope_key_unique", unique: true }
);
idempotencyRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const IdempotencyRecordModel = defineModel(
	"IdempotencyRecord",
	idempotencyRecordSchema
);
export type IdempotencyRecord = InferSchemaType<typeof idempotencyRecordSchema>;

/* -------------------------------------------------------------------------- */
/* Mobile push notifications (Expo).                                          */
/* -------------------------------------------------------------------------- */

export const PUSH_TOKEN_PLATFORMS = ["ios", "android"] as const;

/**
 * PushToken — one row per device (Expo push token). A token belongs to the
 * last user who registered it (a device that switches accounts moves once
 * the previous account's session on it has ended). `sessionId` is the
 * session that registered it: pushes go only to tokens whose session is
 * still live, so signing out, revoking or expiring that session stops them
 * even when the device never sent its DELETE. Pruned when Expo reports
 * `DeviceNotRegistered`.
 */
const pushTokenSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		deviceName: { default: "", maxlength: 100, type: String },
		lastUsedAt: { default: Date.now, type: Date },
		platform: { enum: PUSH_TOKEN_PLATFORMS, required: true, type: String },
		/** Better Auth session that registered the token (absent on legacy rows: never pushed). */
		sessionId: { ref: "Session", type: Schema.Types.ObjectId },
		token: { required: true, type: String },
		userId: { ref: "User", required: true, type: Schema.Types.ObjectId },
	},
	{ collection: "push_tokens", versionKey: false }
);
pushTokenSchema.index({ token: 1 }, { unique: true });
pushTokenSchema.index({ userId: 1, lastUsedAt: -1 });

export const PushTokenModel = defineModel("PushToken", pushTokenSchema);
export type PushToken = InferSchemaType<typeof pushTokenSchema>;

/** Expo keeps receipts ~24 h; unchecked tickets are dropped after that. */
export const PUSH_TICKET_TTL_SECONDS = 24 * 3600;

/**
 * PushTicket — an accepted Expo ticket waiting for its receipt (checked by the
 * `push-receipts` job, which prunes tokens whose receipt says
 * `DeviceNotRegistered`). Holds no message content.
 */
const pushTicketSchema = new Schema(
	{
		createdAt: { default: Date.now, type: Date },
		receiptId: { required: true, type: String },
		token: { required: true, type: String },
	},
	{ collection: "push_tickets", versionKey: false }
);
pushTicketSchema.index({ receiptId: 1 }, { unique: true });
pushTicketSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: PUSH_TICKET_TTL_SECONDS }
);

export const PushTicketModel = defineModel("PushTicket", pushTicketSchema);
export type PushTicket = InferSchemaType<typeof pushTicketSchema>;

/**
 * PushOnce — exactly-once claims for scheduled pushes (e.g.
 * `event-starting:<eventId>:<startAt>`): inserted before notifying, a
 * duplicate key means another run already did it. Expires after `expiresAt`.
 */
const pushOnceSchema = new Schema(
	{
		expiresAt: { required: true, type: Date },
		key: { required: true, type: String },
	},
	{ collection: "push_once", versionKey: false }
);
pushOnceSchema.index({ key: 1 }, { unique: true });
pushOnceSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PushOnceModel = defineModel("PushOnce", pushOnceSchema);
export type PushOnce = InferSchemaType<typeof pushOnceSchema>;

/**
 * FeatureFlag: an admin's override of one registered feature flag
 * (`@hype/contracts/flag-registry`). A key without a row uses the registry
 * default; keys outside the registry are refused by the service
 * (`apps/server/src/services/core/flags.ts`). `updatedBy` / `updatedAt` are
 * the audit of the last switch.
 */
const featureFlagSchema = new Schema(
	{
		enabled: { required: true, type: Boolean },
		key: { required: true, type: String },
		updatedAt: { default: Date.now, required: true, type: Date },
		updatedBy: { ref: "User", type: Schema.Types.ObjectId },
	},
	{ collection: "feature_flags", versionKey: false }
);
featureFlagSchema.index({ key: 1 }, { unique: true });

export const FeatureFlagModel = defineModel("FeatureFlag", featureFlagSchema);
export type FeatureFlag = InferSchemaType<typeof featureFlagSchema>;
