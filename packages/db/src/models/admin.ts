// Work package: admin
//
// Admin console: users, roles, bans, alerts, server logs, discord admin, followups.
//
// Legacy tables: `alert` (two fixed rows) → SiteAlert, `serverlogs` → ServerLog.
// Staff roles from manage.php live in the core `RoleGrant` (legacy `role`
// table: nickname, SourceMod flags, expiry) — the single source of truth; the
// site role on Better Auth `user.role` is derived from its flags.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { exemptLegacy, legacyField, legacyPlugin } from "../lib/legacy";
import type { LegacyTableEntry } from "../lib/legacy-table-map";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* SiteAlert — legacy `alert` (id 1 = global priority alert, id 2 = home).     */
/* -------------------------------------------------------------------------- */

export const SITE_ALERT_KEYS = ["global", "home"] as const;
export type SiteAlertKey = (typeof SITE_ALERT_KEYS)[number];

/** Legacy alert.id → key. */
export const SITE_ALERT_LEGACY_IDS: Record<number, SiteAlertKey> = {
	1: "global",
	2: "home",
};

/** `gradient` (random animated gradient) is only allowed on the global alert. */
export const SITE_ALERT_COLORS = [
	"gradient",
	"primary",
	"info",
	"warning",
	"danger",
	"success",
	"light",
	"dark",
] as const;
export type SiteAlertColor = (typeof SITE_ALERT_COLORS)[number];

export const SITE_ALERT_VIDEO_TYPES = ["none", "twitch", "youtube"] as const;
export type SiteAlertVideoType = (typeof SITE_ALERT_VIDEO_TYPES)[number];

const siteAlertSchema = new Schema(
	{
		...legacyField, // id (1 | 2)
		background: { default: "", type: String }, // background (https image URL)
		color: { default: "primary", enum: SITE_ALERT_COLORS, type: String }, // color
		icon: { default: "", type: String }, // icon (legacy FontAwesome class, kept as a free-form label)
		key: { enum: SITE_ALERT_KEYS, required: true, type: String, unique: true }, // derived from id
		message: { default: "", type: String }, // message (markdown; legacy literal "\n" → real newline)
		title: { default: "", type: String }, // title
		updatedBy: { ref: "User", type: ObjectId },
		version: { default: () => new Date(), type: Date }, // date (bumped on every save → re-shows dismissed alerts)
		videoLink: { default: "", type: String }, // video_link (Twitch login or YouTube video id)
		videoType: {
			default: "none",
			enum: SITE_ALERT_VIDEO_TYPES,
			type: String,
		}, // video_type
	},
	{ collection: "site_alerts", timestamps: true }
);
siteAlertSchema.plugin(legacyPlugin);

export const SiteAlertModel = defineModel("SiteAlert", siteAlertSchema);
export type SiteAlert = InferSchemaType<typeof siteAlertSchema>;

/* -------------------------------------------------------------------------- */
/* SitePromo — new: on/off switch per cross-promotion (copy lives in the web  */
/* app). The key is the `_id`, so it needs no extra unique index.             */
/* -------------------------------------------------------------------------- */

export const SITE_PROMO_KEYS = ["renown"] as const;
export type SitePromoKey = (typeof SITE_PROMO_KEYS)[number];

const sitePromoSchema = new Schema(
	{
		_id: { enum: SITE_PROMO_KEYS, required: true, type: String },
		enabled: { default: false, type: Boolean },
		updatedBy: { ref: "User", type: ObjectId },
	},
	{ collection: "site_promos", timestamps: true }
);

export const SitePromoModel = defineModel("SitePromo", sitePromoSchema);
export type SitePromo = InferSchemaType<typeof sitePromoSchema>;

/* -------------------------------------------------------------------------- */
/* ServerLog — legacy `serverlogs`: staff action audit log + follow-up flow.   */
/* Written by game servers (moderation), RCON, and website staff tools.        */
/* Flow: optional → required (root requests) → submitted (staff explains)      */
/*        → rejected (root) → submitted …                                      */
/* -------------------------------------------------------------------------- */

export const SERVER_LOG_STATUSES = [
	"none", // legacy ''
	"optional", // Optional (default for new logs)
	"required", // Required
	"submitted", // Submitted
	"rejected", // Rejected
	"not_accepted", // Not Accepted
] as const;
export type ServerLogStatus = (typeof SERVER_LOG_STATUSES)[number];

/** Legacy status string → new status. */
export const SERVER_LOG_LEGACY_STATUS: Record<string, ServerLogStatus> = {
	"": "none",
	"Not Accepted": "not_accepted",
	Optional: "optional",
	Rejected: "rejected",
	Required: "required",
	Submitted: "submitted",
};

const serverLogSchema = new Schema(
	{
		...legacyField, // id
		actorId: { ref: "User", type: ObjectId }, // steamid → User (resolved on import; may be unset for unknown staff)
		createdAt: { default: Date.now, type: Date }, // date
		explainedAt: { type: Date },
		explanation: { default: "", type: String }, // explanation (plain text)
		hostname: { default: "Website", type: String }, // hostname ("Website", "RCON" or game server name)
		message: { required: true, type: String }, // log (plain text; legacy HTML stripped on import)
		name: { default: "", type: String }, // name (actor display name at the time)
		reviewedAt: { type: Date },
		reviewedBy: { ref: "User", type: ObjectId },
		status: { default: "optional", enum: SERVER_LOG_STATUSES, type: String }, // status
		steamId: { default: "", type: String }, // steamid (Steam3 → SteamID64)
	},
	{ collection: "server_logs", versionKey: false }
);
serverLogSchema.plugin(legacyPlugin);
// 76 legacy log rows (ids from 107397) have an empty `log`.
exemptLegacy(serverLogSchema, { message: ["required"] });
serverLogSchema.index({ createdAt: -1 });
serverLogSchema.index({ actorId: 1, createdAt: -1 });
serverLogSchema.index({ steamId: 1, createdAt: -1 });
// Log browser filters (newest first by _id).
serverLogSchema.index({ status: 1, _id: -1 });
serverLogSchema.index({ hostname: 1, _id: -1 });
serverLogSchema.index({ actorId: 1, _id: -1 });

export const ServerLogModel = defineModel("ServerLog", serverLogSchema);
export type ServerLog = InferSchemaType<typeof serverLogSchema>;

/* -------------------------------------------------------------------------- */
/* Staff roles editable from /admin/staff. Stored as core RoleGrant rows.      */
/* -------------------------------------------------------------------------- */

export const STAFF_ROLES = ["mod", "admin", "root"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/* -------------------------------------------------------------------------- */
/* Migration map (consumed by the import tooling)                              */
/* -------------------------------------------------------------------------- */

export const adminLegacyTableMap: Record<string, LegacyTableEntry> = {
	alert: {
		collection: "site_alerts",
		fields: {
			background: "background",
			color: "color", // same enum values
			date: "version", // unix ts → Date
			icon: "icon",
			id: "legacyId", // also → key via SITE_ALERT_LEGACY_IDS
			message: "message", // literal "\\n" → "\n"
			title: "title",
			video_link: "videoLink",
			video_type: "videoType", // None|Twitch|YouTube → none|twitch|youtube
		},
		model: "SiteAlert",
		refs: {},
	},
	serverlogs: {
		collection: "server_logs",
		fields: {
			date: "createdAt", // unix ts → Date
			explanation: "explanation",
			hostname: "hostname",
			id: "legacyId",
			log: "message", // HTML → plain text
			name: "name",
			status: "status", // via SERVER_LOG_LEGACY_STATUS
			steamid: "steamId", // Steam3 → SteamID64; also resolved to actorId
		},
		model: "ServerLog",
		refs: { steamid: "User" },
	},
};
