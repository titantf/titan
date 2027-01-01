// Partner servers (titantf/titan#1146): game servers titan does not run that
// pay titan XP to their players (Renown first). Staff register one and hand
// its key to the server's admins; the titan-partner plugin signs its XP
// reports with it (apps/server/src/services/partner-xp).
//
// - partner_servers: one row per server, the key's sha256 only;
// - partner_xp_reports: one row per paid report, unique per server and report
//   id (a retried report pays once), kept 180 days;
// - partner_xp_hours: XP paid per player (`s:<steamId>`) and per server
//   (`p:<id>`) and UTC hour, for the hourly caps, kept 4 days (a report may
//   arrive up to 72 hours late and counts in its own hour).
import { PARTNER_STATUSES, PARTNER_TIERS } from "@hype/contracts/partner-xp";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const partnerServerSchema = new Schema(
	{
		createdById: { default: null, ref: "User", type: ObjectId },
		/**
		 * sha256 (hex) of the key's secret part. It is also the HMAC key the
		 * plugin signs with, so the secret itself is never sent or stored.
		 */
		keyHash: { required: true, type: String },
		/** Last 4 characters of the key, to tell keys apart in the staff view. */
		keyHint: { default: "", type: String },
		keyIssuedAt: { default: Date.now, type: Date },
		lastReportAt: { default: null, type: Date },
		name: { maxlength: 64, required: true, trim: true, type: String },
		note: { default: "", maxlength: 300, trim: true, type: String },
		/** The UTC hour it was last paused for going over the limit (#6434). */
		overHour: { default: null, type: Date },
		/** Why it was paused (staff, or the hourly XP anomaly check). */
		pausedReason: { default: "", type: String },
		reports: { default: 0, type: Number },
		status: { default: "active", enum: PARTNER_STATUSES, type: String },
		tier: { default: "trial", enum: PARTNER_TIERS, type: String },
		/**
		 * titan's staff get SourceMod admin on this server (titantf/titan#57):
		 * staff turn it on for partners titan trusts (Renown, AOT).
		 */
		titanStaff: { default: false, type: Boolean },
		/** XP paid to players since the server joined (held XP not included). */
		xpPaid: { default: 0, type: Number },
	},
	{ collection: "partner_servers", timestamps: true }
);
partnerServerSchema.index({ status: 1, createdAt: -1 });

export const PartnerServerModel = defineModel(
	"PartnerServer",
	partnerServerSchema
);
export type PartnerServer = InferSchemaType<typeof partnerServerSchema>;

const reportLineSchema = new Schema(
	{
		/** XP the counters were worth before the tier share and the caps. */
		base: { default: 0, type: Number },
		/** No titan account: `xp` is kept for the player to claim. */
		held: { default: false, type: Boolean },
		steamId: { required: true, type: String },
		userId: { default: null, ref: "User", type: ObjectId },
		/** XP paid (or held) after the tier share and the caps. */
		xp: { default: 0, type: Number },
	},
	{ _id: false }
);

const partnerXpReportSchema = new Schema(
	{
		/** End of the reported window (the plugin's clock, checked on arrival). */
		at: { required: true, type: Date },
		from: { required: true, type: Date },
		map: { default: "", type: String },
		mvm: { default: false, type: Boolean },
		partnerId: { ref: "PartnerServer", required: true, type: ObjectId },
		players: { default: [], type: [reportLineSchema] },
		/** The plugin's report id (idempotency key). */
		reportId: { required: true, type: String },
		tier: { enum: PARTNER_TIERS, required: true, type: String },
		xp: { default: 0, type: Number },
	},
	{ collection: "partner_xp_reports", timestamps: true }
);
partnerXpReportSchema.index({ partnerId: 1, reportId: 1 }, { unique: true });
partnerXpReportSchema.index({ partnerId: 1, createdAt: -1 });
partnerXpReportSchema.index({ "players.steamId": 1, createdAt: -1 });
partnerXpReportSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: 180 * 24 * 3600 }
);

export const PartnerXpReportModel = defineModel(
	"PartnerXpReport",
	partnerXpReportSchema
);
export type PartnerXpReport = InferSchemaType<typeof partnerXpReportSchema>;

const partnerXpHourSchema = new Schema(
	{
		/** Start of the UTC hour. */
		hour: { required: true, type: Date },
		/** `s:<steamId64>` (a player) or `p:<partner id>` (a server). */
		key: { required: true, type: String },
		xp: { default: 0, type: Number },
	},
	{ collection: "partner_xp_hours" }
);
partnerXpHourSchema.index({ key: 1, hour: 1 }, { unique: true });
partnerXpHourSchema.index({ hour: 1 }, { expireAfterSeconds: 4 * 24 * 3600 });

export const PartnerXpHourModel = defineModel(
	"PartnerXpHour",
	partnerXpHourSchema
);
