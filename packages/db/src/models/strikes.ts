// Work package: admin. Strikes (#221, new, no legacy table).
//
// - Strike: one strike on a player or a staff member. It counts until it is
//   taken back (`removedAt`); there is no expiry. `incidentKey` is unique, so
//   one incident gives one strike however often it is reported or retried.
//   `pendingBan` is a ban the strike ordered that is not written yet: it is
//   made right after the strike's transaction, in the ban's own, and a job
//   retries it (apps/server/src/services/admin/strike-ban.ts). `autoBanIds`
//   are the bans it caused by reaching the limit, `banId` a timed ban staff
//   gave with it. `confirm` is the permanent ban that waits for staff with
//   rights on every server, because the giver's role covers only some.
//   Written only by apps/server/src/services/admin/strike*.ts.
// - StrikeSettings: the one settings row root edits. Defaults and limits live
//   in `@hype/contracts/strikes`.
import {
	STRIKE_CONFIRMS,
	STRIKE_LIMITS,
	STRIKE_SOURCES,
} from "@hype/contracts/strikes";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** The one settings row (`key`). */
export const STRIKE_SETTINGS_KEY = "strikes";

/** A ban the strike ordered: the length, the servers and whose name is on it. */
const pendingBanSchema = new Schema(
	{
		/** By reaching the limit; false is the timed ban staff gave with it. */
		auto: { required: true, type: Boolean },
		/** The issuer; null for the system (a strike for a false ban). */
		byId: { default: null, ref: "User", type: ObjectId },
		byName: { default: "", type: String },
		bySteamId: { default: null, type: String },
		/** 0 is a permanent ban. */
		minutes: { min: 0, required: true, type: Number },
		/** Unset is every server and the website. */
		servers: { default: undefined, type: [String] },
	},
	{ _id: false }
);

const strikeSchema = new Schema(
	{
		/** The automatic bans this strike caused by reaching the limit. */
		autoBanIds: { default: [], type: [{ ref: "Ban", type: ObjectId }] },
		/** The timed ban given with it, if any. */
		banId: { default: null, ref: "Ban", type: ObjectId },
		confirm: {
			default: null,
			enum: [...STRIKE_CONFIRMS, null],
			type: String,
		},
		confirmedAt: { default: null, type: Date },
		confirmedById: { default: null, ref: "User", type: ObjectId },
		confirmReason: {
			default: null,
			maxlength: STRIKE_LIMITS.maxReason,
			type: String,
		},
		createdAt: { required: true, type: Date },
		evidence: {
			default: null,
			maxlength: STRIKE_LIMITS.maxEvidence,
			type: String,
		},
		/** The staff member who gave it; null for an automatic strike. */
		givenById: { default: null, ref: "User", type: ObjectId },
		/** What it was for, when that has an id (`ban-review:<case>:<user>`). */
		incidentKey: { type: String },
		pendingBan: { default: null, type: pendingBanSchema },
		reason: {
			maxlength: STRIKE_LIMITS.maxReason,
			required: true,
			type: String,
		},
		removedAt: { default: null, type: Date },
		removedById: { default: null, ref: "User", type: ObjectId },
		removeReason: {
			default: null,
			maxlength: STRIKE_LIMITS.maxReason,
			type: String,
		},
		/** The ban review behind an automatic strike. */
		reviewId: { default: null, ref: "BanReview", type: ObjectId },
		serverId: { default: null, type: String },
		serverName: { default: null, maxlength: 200, type: String },
		source: { enum: STRIKE_SOURCES, required: true, type: String },
		steamId: { required: true, type: String },
		/** The player's site role then: only higher ranks see a staff strike. */
		targetRole: { default: "user", type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "strikes" }
);
strikeSchema.index({ userId: 1, createdAt: -1 });
// At each sign-in: strikes a deleted account left behind (../lib/kept-bans.ts).
strikeSchema.index({ steamId: 1 });
strikeSchema.index(
	{ incidentKey: 1 },
	{
		partialFilterExpression: { incidentKey: { $type: "string" } },
		unique: true,
	}
);
strikeSchema.index({ autoBanIds: 1 });
// The few strikes whose ban is still to be written (the retry job).
strikeSchema.index({ "pendingBan.minutes": 1 }, { sparse: true });

export const StrikeModel = defineModel("Strike", strikeSchema);
export type StrikeDoc = InferSchemaType<typeof strikeSchema>;

const strikeSettingsSchema = new Schema(
	{
		autoBan: { required: true, type: Boolean },
		key: { default: STRIKE_SETTINGS_KEY, type: String, unique: true },
		limit: {
			max: STRIKE_LIMITS.maxLimit,
			min: STRIKE_LIMITS.minLimit,
			required: true,
			type: Number,
		},
		updatedBy: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "strike_settings", timestamps: true }
);

export const StrikeSettingsModel = defineModel(
	"StrikeSettings",
	strikeSettingsSchema
);
