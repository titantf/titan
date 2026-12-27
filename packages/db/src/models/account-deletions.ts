// Account data (/settings/data): deletion requests and export links.
//
// AccountDeletion: a player's request to delete their account. It waits 14
// days (`pending`, cancellable), then the `core-account-deletions` job runs it.
// A finished row is cut down to the deletion record (CEO decision, 7 Dec
// 2026): no user id, SteamID or name, only a keyed hash of the account id,
// the times and the counts per collection (the notice contacts are cleared
// too). It is kept 5 years and the TTL
// index on `keepUntil` removes it then; a cancelled row goes after 30 days.
//
// AccountExport: one export download link. The file itself is never stored:
// it is built when the link is used. The TTL index removes the link row.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

export const ACCOUNT_DELETION_STATUSES = [
	"pending",
	"running",
	"done",
	"cancelled",
	"failed",
] as const;
export type AccountDeletionStatus = (typeof ACCOUNT_DELETION_STATUSES)[number];

/** Why a due run was put off (cleared when it runs). */
export const ACCOUNT_DELETION_HOLDS = [
	"banned",
	"blocked",
	"error",
	"staff",
] as const;

const accountDeletionSchema = new Schema(
	{
		/** HMAC of the user id (DELETION_RECORD_SECRET), set when it is done. */
		accountHash: { default: null, type: String },
		/** Rows kept without the player's SteamID or name, by collection. */
		anonymised: { default: {}, type: Mixed },
		/** Runs started, for the retry limit; a run that was put off is none. */
		attempts: { default: 0, type: Number },
		cancelledAt: { default: null, type: Date },
		completedAt: { default: null, type: Date },
		/** Rows deleted, by collection. */
		deleted: { default: {}, type: Mixed },
		/** Collections a step failed on, for staff to finish by hand. */
		failed: { default: [], type: [String] },
		heldReason: { default: null, enum: ACCOUNT_DELETION_HOLDS, type: String },
		/** When the TTL index deletes the row. */
		keepUntil: { required: true, type: Date },
		/**
		 * Where the "your account was deleted" notice goes (#205): the verified
		 * contact email and the linked Discord user id, saved by the first run
		 * before anything is erased (a retry would find them gone). Cleared in
		 * the record once the notice is queued.
		 */
		noticeDiscordId: { default: null, type: String },
		noticeEmail: { default: null, type: String },
		/** The first run saved the notice contacts (even when there were none). */
		noticeSavedAt: { default: null, type: Date },
		requestedAt: { default: Date.now, required: true, type: Date },
		/** Not run before this time (confirmation + 14 days, or a put-off run). */
		runAfter: { required: true, type: Date },
		startedAt: { default: null, type: Date },
		/** Who asked: the player, or a root admin on their behalf. */
		startedBy: { default: "user", enum: ["user", "admin"], type: String },
		status: {
			default: "pending",
			enum: ACCOUNT_DELETION_STATUSES,
			required: true,
			type: String,
		},
		/** SteamID64 of the account until the run; unset in the record. */
		steamId: { default: null, type: String },
		/** The account until the run; unset in the record. */
		userId: { default: null, type: ObjectId },
	},
	{ collection: "account_deletions", versionKey: false }
);
accountDeletionSchema.index({ userId: 1, status: 1 });
accountDeletionSchema.index({ status: 1, runAfter: 1 });
accountDeletionSchema.index({ keepUntil: 1 }, { expireAfterSeconds: 0 });

export const AccountDeletionModel = defineModel(
	"AccountDeletion",
	accountDeletionSchema
);
export type AccountDeletion = InferSchemaType<typeof accountDeletionSchema>;

const accountExportSchema = new Schema(
	{
		createdAt: { default: Date.now, required: true, type: Date },
		downloads: { default: 0, type: Number },
		/** The link stops working then; the TTL index removes the row. */
		expiresAt: { required: true, type: Date },
		userId: { required: true, type: ObjectId },
	},
	{ collection: "account_exports", versionKey: false }
);
accountExportSchema.index({ userId: 1, createdAt: -1 });
accountExportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AccountExportModel = defineModel(
	"AccountExport",
	accountExportSchema
);
export type AccountExportRow = InferSchemaType<typeof accountExportSchema>;
