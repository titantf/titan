// Work package: core (foundation). Shared by every other package.
import type { PushCategory } from "@hype/contracts/push";
import { PUSH_CATEGORIES } from "@hype/contracts/push";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { flairLoadoutSchema } from "./flair";
import {
	birthdaySchema,
	siteSettingsSchema,
	weeklySchema,
} from "./profile-parts";

const { ObjectId, Mixed } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Profile — 1:1 with the Better Auth `user` document.                         */
/* Every column of the legacy MySQL `user` table is mapped here (legacy name in */
/* the trailing comment). Legacy unix timestamps (INT) become `Date`.          */
/* Legacy `name` / `avatar` are also mirrored on User.name / User.image.       */
/* Legacy `banned` is an April Fools 2019 counter (stats.aprilFools2019Bans);  */
/* real bans live in the `ban` table → Ban + User.banned (admin plugin).       */
/* Legacy `role` table (flags b/o/z = admin/mod/root) → User.role;             */
/* flag `r` (Titan+) → Profile.plusUntil. Raw flags are kept in RoleGrant.    */
/* -------------------------------------------------------------------------- */

/** Wallet balances. All integers. `credits` are stored in CENTS (legacy `currency` was a dollar DECIMAL: legacy 12.34 → 1234). */
export const CURRENCY_FIELDS = [
	"credits",
	"gems",
	"luckycoins",
	"tokens",
] as const;
export type Currency = (typeof CURRENCY_FIELDS)[number];

const gameSettingsSchema = new Schema(
	{
		autoConvert: { default: false, type: Boolean }, // autoconvert
		botChat: { default: true, type: Boolean }, // botchat
		challengeNotifications: { default: true, type: Boolean }, // challengenotifications
		chatBubbles: { default: true, type: Boolean }, // (new) other players' chat bubbles shown
		chatPrefix: { default: "", type: String }, // chatprefix (legacy code referenced a non-existent column; kept for the game plugin)
		connectNotifications: { default: true, type: Boolean }, // connectnotifications
		dropGems: { default: 1, type: Number }, // dropgems
		dropLucky: { default: 1, type: Number }, // droplucky
		dropXp: { default: 1, type: Number }, // dropxp
		globalChat: { default: true, type: Boolean }, // globalchat
		helpMenu: { default: true, type: Boolean }, // helpmenu
		hideChat: { default: false, type: Boolean }, // hidechat
		hideEffects: { default: false, type: Boolean }, // hideeffects
		installed: { default: false, type: Boolean }, // installed (game sounds/content installed)
		itemNotifications: { default: true, type: Boolean }, // itemnotifications
		jobProgress: { default: true, type: Boolean }, // jobprogress
		jobStats: { default: true, type: Boolean }, // jobstats
		levelHud: { default: 1, type: Number }, // levelhud
		levelHudAnimation: { default: 1, type: Number }, // levelhudanimation
		levelHudPercent: { default: false, type: Boolean }, // levelhudpercent
		levelTiers: { default: 1, type: Number }, // leveltiers
		levelUpNotifications: { default: 1, type: Number }, // levelupnotifications
		loadoutPreset: { default: 0, type: Number }, // loadout_preset
		logo: { default: true, type: Boolean }, // logo
		missionProgress: { default: true, type: Boolean }, // missionprogress
		missionStats: { default: true, type: Boolean }, // missionstats
		missions: { default: true, type: Boolean }, // missions
		mute: { default: false, type: Boolean }, // mute
		pyroVision: { default: false, type: Boolean }, // pyrovision
		questNotifications: { default: true, type: Boolean }, // questnotifications
		reanimators: { default: 1, type: Number }, // reanimators
		reloadConsumable: { default: false, type: Boolean }, // reloadconsumable
		roundNotifications: { default: true, type: Boolean }, // roundnotifications
		shortChatPrefix: { default: false, type: Boolean }, // shortchatprefix
		snow: { default: true, type: Boolean }, // snow
		spectators: { default: 1, type: Number }, // spectators
		supplyFaucets: { default: true, type: Boolean }, // supplyfaucets
		syncNotifications: { default: true, type: Boolean }, // syncnotifications
		tankNotifications: { default: true, type: Boolean }, // tanknotifications
		targetHud: { default: true, type: Boolean }, // targethud
		targetHudColor: { default: "", type: String }, // targethudcolor
		targetHudSpawn: { default: true, type: Boolean }, // targethudspawn
		thirdPerson: { default: false, type: Boolean }, // thirdperson
		tips: { default: true, type: Boolean }, // tips
		unreadNotifications: { default: true, type: Boolean }, // unreadnotifications
		volume: { default: 100, max: 100, min: 0, type: Number }, // volume (legacy DECIMAL 0.0–1.0 → integer percent 0–100)
		waveNotifications: { default: true, type: Boolean }, // wavenotifications
	},
	{ _id: false }
);

/**
 * Mobile push preferences (new). One switch per notification category
 * (NOTIFICATION_CATEGORIES); quiet hours are minutes after local
 * midnight in `quietHours.timezone` (empty → `settings.timezone`, else UTC).
 */
const pushCategoriesSchema = new Schema(
	Object.fromEntries(
		PUSH_CATEGORIES.map((c) => [c, { default: true, type: Boolean }])
	) as Record<PushCategory, { default: true; type: BooleanConstructor }>,
	{ _id: false }
);

const notificationPrefsSchema = new Schema(
	{
		categories: { default: () => ({}), type: pushCategoriesSchema },
		push: { default: true, type: Boolean },
		quietHours: {
			default: () => ({}),
			type: new Schema(
				{
					enabled: { default: false, type: Boolean },
					end: { default: 8 * 60, max: 1439, min: 0, type: Number },
					start: { default: 22 * 60, max: 1439, min: 0, type: Number },
					timezone: { default: "", type: String },
				},
				{ _id: false }
			),
		},
	},
	{ _id: false }
);

/** Timestamps of the last time each daily reward was collected (legacy unix INTs). */
const dailySchema = new Schema(
	{
		comment: { type: Date }, // dailycomment
		forumComment: { type: Date }, // dailyforumcomment
		forumReact: { type: Date }, // dailyforumreact
		forumThread: { type: Date }, // dailyforumthread
		lastDaily: { type: Date }, // daily
		like: { type: Date }, // dailylike
		post: { type: Date }, // dailypost
		visit: { type: Date }, // dailyvisit
	},
	{ _id: false }
);

/** Game statistics written by the game servers. */
const statsSchema = new Schema(
	{
		aprilFools2019Bans: { default: 0, type: Number }, // banned (April Fools 2019 counter — NOT a real ban)
		assists: { default: 0, type: Number }, // assists
		battlepassKillingCamp: { default: 0, type: Number }, // battlepass_killingcamp
		battlepassTourOfDestruction: { default: 0, type: Number }, // battlepass_tourofdestruction
		coinSummerWar2017: { default: 0, type: Number }, // coin_summerwar2017
		deaths: { default: 0, type: Number }, // deaths
		kills: { default: 0, type: Number }, // kills
		questsCompleted: { default: 0, type: Number }, // quest_completed
		robotAssists: { default: 0, type: Number }, // robotassists
		robotDeaths: { default: 0, type: Number }, // robotdeaths
		robotKills: { default: 0, type: Number }, // robotkills
		roundsWon: { default: 0, type: Number }, // rounds_won
		shDodgeballS2: { default: 0, type: Number }, // sh_dodgeball_s2
		speedDodgeball: { default: 0, type: Number }, // speed_db
		speedDodgeballS2: { default: 0, type: Number }, // speed_db_s2
		srDodgeball: { default: 0, type: Number }, // sr_dodgeball
		srDodgeballS2: { default: 0, type: Number }, // sr_dodgeball_s2
		summerChallenge: { default: 0, type: Number }, // summerchallenge
	},
	{ _id: false }
);

const profileSchema = new Schema(
	{
		...legacyField, // id (INT AUTO_INCREMENT)

		// Streaks / rewards
		activityStreak: { default: 0, type: Number }, // activity_streak
		avatar: { default: "", type: String }, // avatar (mirrored to User.image)
		background: { default: "", type: String }, // background
		bio: { default: "", type: String }, // bio (markdown)
		birthday: { required: false, type: birthdaySchema }, // new: day + month only (profile-parts.ts)
		/** Per-campaign progress: legacy dynamic columns battlepass_<url> → `<url>.level`, swords_<url> → `<url>.swords`. */
		campaignProgress: {
			default: () => new Map(),
			of: new Schema(
				{
					level: { default: 0, type: Number },
					swords: { default: 0, type: Number },
				},
				{ _id: false }
			),
			type: Map,
		},
		contactEmail: { default: "", type: String }, // email (user-entered; User.email is a synthetic steam address)
		country: { default: "", type: String }, // country

		// Balances (see CURRENCY_FIELDS) — mutate ONLY via @hype/db/lib/wallet
		credits: { default: 0, min: 0, type: Number }, // currency (DECIMAL dollars → integer cents)
		customTitle: { default: "", type: String }, // admintag
		customTitleColor: { default: "", type: String }, // admincolor
		customUrl: { trim: true, type: String }, // customurl (vanity profile url)
		daily: { default: () => ({}), type: dailySchema },
		/** Equipped flair ids (./flair.ts flairLoadoutSchema, with the medal's year); absent when nothing is worn. */
		flair: { required: false, type: flairLoadoutSchema },
		gameSettings: { default: () => ({}), type: gameSettingsSchema },
		/**
		 * Last write per `gameSettings` key (game API last-write-wins, docs/game/ARCHITECTURE.md §9.3).
		 * Written by the website settings route and by the game's `player.settings.set`.
		 */
		gameSettingsUpdatedAt: { default: () => new Map(), of: Date, type: Map },
		gems: { default: 0, min: 0, type: Number }, // gems
		/**
		 * Bumped by every season contract turn-in, in its transaction
		 * (apps/server/src/services/flair/season.ts). Not a count anyone reads:
		 * the write makes two turn-ins of one player at the same moment conflict,
		 * so the second one counts again and the season reward is not missed.
		 */
		seasonTurnIns: { required: false, type: Number },
		joinedAt: { default: Date.now, type: Date }, // joined
		lastPlayedAt: { type: Date }, // lastplayed
		lastSeenWebAt: { type: Date }, // lastseen_web
		luckycoins: { default: 0, min: 0, type: Number }, // luckycoins
		maxSlots: { default: 0, type: Number }, // maxslots (extra inventory slots)

		// Identity / display
		name: { default: "", type: String }, // name (Steam persona, mirrored to User.name)
		nameColor: { default: "", type: String }, // namecolor_site
		/** Push notification preferences (new; see notificationPrefsSchema). */
		notificationPrefs: { default: () => ({}), type: notificationPrefsSchema },

		// Membership
		plusUntil: { type: Date }, // role.flags 'r' + role.expire (Titan+)
		/** Last write per Titan+ customisation key (customTitle, trailType, …) for game LWW (§9.3). */
		plusUpdatedAt: { default: () => new Map(), of: Date, type: Map },
		score: { default: 0, type: Number }, // score (XP)
		secretKey: { select: false, type: String }, // secretkey (per-user API key, regenerate_key.php)
		serverIp: { default: "", type: String }, // serverip

		settings: { default: () => ({}), type: siteSettingsSchema },
		stats: { default: () => ({}), type: statsSchema },

		// Presence
		status: { default: "", type: String }, // status ("Web" or game server name)
		statusText: { default: "", type: String }, // description (settings "status")
		steamId: { required: true, type: String, unique: true }, // steamid (legacy stored Steam3 "[U:1:x]") → SteamID64 string
		tokens: { default: 0, min: 0, type: Number }, // dailytokens
		tradeUrl: { default: "", type: String }, // tradeurl
		trailColor: { default: "", type: String }, // trailcolor
		trailType: { default: 0, max: 3, min: 0, type: Number }, // trailtype (0 Disabled, 1 Solid, 2 Thick Outline, 3 Thin Outline)
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
		username: { trim: true, type: String }, // username (custom handle)
		weekly: { default: () => ({}), type: weeklySchema },
	},
	{ collection: "profiles", timestamps: true }
);
profileSchema.plugin(legacyPlugin);
profileSchema.index(
	{ username: 1 },
	{
		collation: { locale: "en", strength: 2 },
		partialFilterExpression: { username: { $gt: "" } },
		unique: true,
	}
);
profileSchema.index(
	{ customUrl: 1 },
	{
		collation: { locale: "en", strength: 2 },
		partialFilterExpression: { customUrl: { $gt: "" } },
		unique: true,
	}
);
// Leaderboards sort (score desc, _id asc); the prefix serves rank counts.
profileSchema.index({ score: -1, _id: 1 });
// Directory + admin search sort on (lastSeenWebAt, _id); the prefix also serves range scans.
profileSchema.index({ lastSeenWebAt: -1, _id: -1 });
profileSchema.index({ joinedAt: -1 });
// Home "Birthdays today": only players who saved a birthday are indexed.
profileSchema.index(
	{ "birthday.month": 1, "birthday.day": 1 },
	{ partialFilterExpression: { "birthday.month": { $gt: 0 } } }
);
profileSchema.index({ name: 1 });
// Profile view: country rank / total (countDocuments by country and score).
profileSchema.index({ country: 1, score: -1, _id: 1 });
// Dodgeball leaderboards / records (services/game/presentation-gamemodes/
// dodgeball.ts): only ranked (non-zero) players are indexed.
for (const field of [
	"srDodgeball",
	"speedDodgeball",
	"srDodgeballS2",
	"speedDodgeballS2",
	"shDodgeballS2",
]) {
	profileSchema.index(
		{ [`stats.${field}`]: -1, _id: 1 },
		{ partialFilterExpression: { [`stats.${field}`]: { $gt: 0 } } }
	);
}

export const ProfileModel = defineModel("Profile", profileSchema);
export type Profile = InferSchemaType<typeof profileSchema>;

/* -------------------------------------------------------------------------- */
/* LedgerEntry — append-only log of every balance change (see lib/wallet).    */
/* -------------------------------------------------------------------------- */
const ledgerEntrySchema = new Schema(
	{
		balanceAfter: { required: true, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		currency: { enum: CURRENCY_FIELDS, required: true, type: String },
		delta: { required: true, type: Number },
		meta: { type: Mixed },
		reason: { required: true, type: String }, // e.g. "shop.purchase", "coinflip.win"
		refId: { type: String }, // stringified id of the referenced document
		refType: { type: String }, // e.g. "ShopOrder"
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "ledger_entries", versionKey: false }
);
// A player's own history pages by (createdAt, _id); the currency and reason
// variants serve the history filters and the profit / sparkline aggregations.
ledgerEntrySchema.index({ userId: 1, createdAt: -1, _id: -1 });
ledgerEntrySchema.index({ userId: 1, currency: 1, createdAt: -1, _id: -1 });
ledgerEntrySchema.index({ userId: 1, reason: 1, createdAt: -1, _id: -1 });
ledgerEntrySchema.index({ refType: 1, refId: 1 });

export const LedgerEntryModel = defineModel("LedgerEntry", ledgerEntrySchema);
export type LedgerEntry = InferSchemaType<typeof ledgerEntrySchema>;

/* -------------------------------------------------------------------------- */
/* JobRun and RateLimit (scheduler lock, rate-limit windows): ./jobs-limits.   */
/* -------------------------------------------------------------------------- */
export * from "./jobs-limits";

/* -------------------------------------------------------------------------- */
/* Notification — legacy `notification` table.                                 */
/* -------------------------------------------------------------------------- */
/**
 * Legacy `sender_name` values ("Titan.TF Trading" → "trading") plus `items`
 * (the found-items inbox). One list, declared in `@hype/contracts/push`.
 */
export const NOTIFICATION_CATEGORIES = PUSH_CATEGORIES;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const notificationSchema = new Schema(
	{
		...legacyField, // id
		category: {
			default: "system",
			enum: NOTIFICATION_CATEGORIES,
			type: String,
		}, // sender_name
		createdAt: { default: Date.now, type: Date }, // date
		message: { default: "", type: String }, // message (plain text)
		payload: { type: Mixed }, // parameters (+ anything the UI needs to link)
		/**
		 * New: `true` = waiting for the push dispatcher (every new notification,
		 * via the default); unset once dispatched. Pass `push: false` to keep a
		 * notification in-app only. Imported legacy rows never carry it.
		 */
		push: { default: true, type: Boolean },
		read: { default: false, type: Boolean }, // message_read
		recipientId: { ref: "User", required: true, type: ObjectId }, // recipient_id (steamid)
		senderId: { ref: "User", type: ObjectId }, // sender_id ("BOT" → undefined)
		title: { default: "", type: String }, // title
		type: { required: true, type: String }, // machine type, e.g. "trade.accepted"
		viewed: { default: false, type: Boolean }, // viewed (bell badge seen)
	},
	{ collection: "notifications", versionKey: false }
);
notificationSchema.plugin(legacyPlugin);
notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, read: 1 });
notificationSchema.index({ recipientId: 1, viewed: 1 });
notificationSchema.index({ recipientId: 1, category: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, _id: -1 });
// Retention sweep (apps/server services/retention): oldest first, up to its cutoff.
notificationSchema.index({ createdAt: 1, _id: 1 });
// Push outbox: only rows still waiting for the dispatcher are indexed.
notificationSchema.index(
	{ createdAt: 1 },
	{ name: "push_pending", partialFilterExpression: { push: true } }
);

export const NotificationModel = defineModel(
	"Notification",
	notificationSchema
);
export type Notification = InferSchemaType<typeof notificationSchema>;

/* -------------------------------------------------------------------------- */
/* Activity — global activity feed (home page / rss_activity).                 */
/* Legacy had no table: the feed was a UNION over posts, coinflips, giveaways, */
/* market, etc. New code appends an Activity when something feed-worthy       */
/* happens.                                                                    */
/* -------------------------------------------------------------------------- */
const activitySchema = new Schema(
	{
		actorId: { ref: "User", type: ObjectId },
		createdAt: { default: Date.now, type: Date },
		payload: { type: Mixed },
		refId: { type: String },
		refType: { type: String },
		type: { required: true, type: String }, // e.g. "coinflip.won", "forum.thread"
		visibility: {
			default: "public",
			enum: ["public", "private"],
			type: String,
		},
	},
	{ collection: "activities", versionKey: false }
);
activitySchema.index({ createdAt: -1 });
activitySchema.index({ actorId: 1, createdAt: -1 });
activitySchema.index({ type: 1, createdAt: -1 });

export const ActivityModel = defineModel("Activity", activitySchema);
export type Activity = InferSchemaType<typeof activitySchema>;

/* -------------------------------------------------------------------------- */
/* Ban — legacy `ban` table (site/game bans, history kept).                    */
/* A ban is active when `permanent` or `expiresAt > now`. The admin package    */
/* mirrors the active ban onto User.banned/banReason/banExpires (Better Auth   */
/* admin plugin blocks sign-in); this collection keeps the full history.       */
/* -------------------------------------------------------------------------- */
const banSchema = new Schema(
	{
		...legacyField, // id
		bannedById: { ref: "User", type: ObjectId }, // (new) moderator who issued the ban
		createdAt: { default: Date.now, type: Date }, // date
		expiresAt: { type: Date }, // date + length (unset when permanent)
		lengthSeconds: { default: 0, min: 0, type: Number }, // length (0 = permanent)
		permanent: { default: false, type: Boolean }, // length = 0
		reason: { default: "", type: String }, // reason
		revokedAt: { type: Date }, // (new) unban
		revokedById: { ref: "User", type: ObjectId }, // (new) staff member who lifted it (website unban)
		sbppId: { type: Number }, // SourceBans++ `bid` of an imported legacy in-game ban; set only by the import (packages/migrate/src/sbpp.ts), which upserts by it
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		userId: { ref: "User", type: ObjectId }, // resolved from steamid (unset if the user never signed in)
	},
	{ collection: "bans", versionKey: false }
);
banSchema.plugin(legacyPlugin);
banSchema.index({ steamId: 1, createdAt: -1 });
banSchema.index({ userId: 1, createdAt: -1 });
// One document per imported SourceBans++ ban. These carry no `legacyId`:
// in this collection every `legacyId` is a row of the legacy `ban` table.
banSchema.index(
	{ sbppId: 1 },
	{ partialFilterExpression: { sbppId: { $exists: true } }, unique: true }
);

export const BanModel = defineModel("Ban", banSchema);
export type Ban = InferSchemaType<typeof banSchema>;

/* -------------------------------------------------------------------------- */
/* Referral: legacy `referral` table; the model lives in ./referral.          */
/* -------------------------------------------------------------------------- */
export * from "./referral";

/* -------------------------------------------------------------------------- */
/* RoleGrant — legacy `role` table (SourceMod-style admin flags).              */
/* Game servers still consume the raw flags, so they are kept verbatim.        */
/* Derived site state: 'z' → root, 'b' → admin, 'o' → mod (User.role);        */
/* 'r' (and any staff flag) → Titan+ (Profile.plusUntil). A grant is active    */
/* when `expiresAt` is unset (legacy expire = 0) or in the future.             */
/* -------------------------------------------------------------------------- */
const roleGrantSchema = new Schema(
	{
		...legacyField, // id
		expiresAt: { type: Date }, // expire (0 → unset = permanent)
		flags: { default: "", type: String }, // flags (letters only, e.g. "rt")
		immunity: { default: 0, type: Number }, // flags ":N" suffix (e.g. "rt:2" → 2)
		nickname: { default: "", type: String }, // nickname
		steamId: { required: true, type: String, unique: true }, // steamid (one row per player)
		userId: { ref: "User", type: ObjectId }, // resolved from steamid
	},
	{ collection: "role_grants", timestamps: true }
);
roleGrantSchema.plugin(legacyPlugin);
roleGrantSchema.index({ expiresAt: 1 });
roleGrantSchema.index({ userId: 1 });

export const RoleGrantModel = defineModel("RoleGrant", roleGrantSchema);
export type RoleGrant = InferSchemaType<typeof roleGrantSchema>;

/* -------------------------------------------------------------------------- */
/* DeviceSession — device info + user nickname for a Better Auth session       */
/* (legacy `session` columns name/browser/os/mobile/country/ip). Legacy        */
/* plaintext tokens are NOT migrated: everyone signs in again, imported rows   */
/* only serve as login history (`sessionId` unset).                            */
/* -------------------------------------------------------------------------- */
const deviceSessionSchema = new Schema(
	{
		...legacyField, // id
		browser: { default: "", type: String }, // browser ("Steam MOTD" for in-game browser)
		country: { default: "", type: String }, // country
		createdAt: { default: Date.now, type: Date }, // date
		ip: { default: "", type: String }, // ip
		mobile: { default: false, type: Boolean }, // mobile
		name: { default: "", maxlength: 64, type: String }, // name (device nickname)
		os: { default: "", type: String }, // os
		sessionId: { ref: "Session", type: ObjectId }, // Better Auth session (token never stored here)
		steamId: { type: String }, // steamid (SteamID64)
		userId: { ref: "User", type: ObjectId }, // steamid → user
	},
	{ collection: "device_sessions", versionKey: false }
);
deviceSessionSchema.plugin(legacyPlugin);
deviceSessionSchema.index(
	{ sessionId: 1 },
	{
		partialFilterExpression: { sessionId: { $exists: true } },
		unique: true,
	}
);
deviceSessionSchema.index({ userId: 1, createdAt: -1 });
// Retention sweep (apps/server services/retention): oldest first, up to its cutoff.
deviceSessionSchema.index({ createdAt: 1, _id: 1 });

export const DeviceSessionModel = defineModel(
	"DeviceSession",
	deviceSessionSchema
);
export type DeviceSession = InferSchemaType<typeof deviceSessionSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export interface LegacyTableMapping {
	collection: string;
	/** legacy column → new field path (dot notation) or null when dropped. */
	fields: Record<string, string | null>;
	model: string;
	/** Optional notes for the migrator (value transforms). */
	notes?: string;
	/** legacy column → model it references. */
	refs: Record<string, string>;
	/** Post-process the converted document (null drops the row). */
	transform?: (doc: Record<string, unknown>) => Record<string, unknown> | null;
}

/**
 * Legacy `ban` row → Ban document: every row is imported (expired ones as
 * history), `length = 0` is permanent, else it expires at date + length.
 */
export function legacyBanTransform(
	doc: Record<string, unknown>
): Record<string, unknown> {
	const length = Math.max(0, Number(doc.lengthSeconds ?? 0) || 0);
	const created = doc.createdAt instanceof Date ? doc.createdAt : new Date(0);
	const { expiresAt: _drop, ...rest } = doc;
	return {
		...rest,
		lengthSeconds: length,
		permanent: length === 0,
		reason: String(doc.reason ?? ""),
		...(length === 0
			? {}
			: { expiresAt: new Date(created.getTime() + length * 1000) }),
	};
}

export const coreLegacyTableMap: Record<string, LegacyTableMapping> = {
	ban: {
		collection: "bans",
		fields: {
			date: "createdAt", // unix → Date
			id: "legacyId",
			length: "lengthSeconds", // also permanent = length === 0, expiresAt = date + length
			reason: "reason",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId when the user exists)
		},
		model: "Ban",
		notes:
			"permanent = length === 0; expiresAt = date + length (legacyBanTransform). Every row is imported (expired ones as history); active bans are also mirrored to user.banned/banReason/banExpires.",
		refs: { steamid: "User" },
		transform: legacyBanTransform,
	},
	notification: {
		collection: "notifications",
		fields: {
			date: "createdAt",
			id: "legacyId",
			message: "message",
			message_read: "read", // tinyint → boolean
			parameters: "payload.parameters", // deep-link parameter, resolved by services/core/notifications linkFor()
			recipient_id: "recipientId", // Steam3 → User._id
			sender_id: "senderId", // 'BOT' → unset, Steam3 → User._id
			sender_name: "category", // 'Titan.TF Trading' → 'trading' (lower-cased suffix)
			title: "title",
			viewed: "viewed",
		},
		model: "Notification",
		notes:
			"type = 'legacy'. category = sender_name without the 'Titan.TF ' prefix, lower-cased (unknown → 'system').",
		refs: { recipient_id: "User", sender_id: "User" },
	},
	referral: {
		collection: "referrals",
		fields: {
			date: "createdAt",
			id: "legacyId",
			referrer: "referrerSteamId", // Steam3 → SteamID64 (+ referrerId)
			steamid: "referredSteamId", // Steam3 → SteamID64 (+ referredId)
		},
		model: "Referral",
		refs: { referrer: "User", steamid: "User" },
	},
	role: {
		collection: "role_grants",
		fields: {
			expire: "expiresAt", // 0 → unset (permanent)
			flags: "flags", // "abc:80" → flags "abc" + immunity 80
			id: "legacyId",
			nickname: "nickname",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId)
		},
		model: "RoleGrant",
		notes:
			"Also derive user.role (z → root, b → admin, o → mod) and profile.plusUntil (any of r/b/o/z; expire 0 → far future) for active grants.",
		refs: { steamid: "User" },
	},
	session: {
		collection: "device_sessions",
		fields: {
			browser: "browser",
			country: "country",
			date: "createdAt",
			id: "legacyId",
			ip: "ip",
			mobile: "mobile",
			name: "name",
			os: "os",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId)
			token: null, // dropped: plaintext legacy tokens must never be migrated (all users sign in again via Better Auth)
		},
		model: "DeviceSession",
		notes:
			"Imported rows are login history only (sessionId unset). Rows from the novus game-session table with the same name are NOT this table.",
		refs: { steamid: "User" },
	},
	user: {
		collection: "profiles",
		fields: {
			activity_streak: "activityStreak",
			admincolor: "customTitleColor",
			admintag: "customTitle",
			assists: "stats.assists",
			autoconvert: "gameSettings.autoConvert",
			avatar: "avatar", // also user.image
			background: "background",
			banned: "stats.aprilFools2019Bans", // April Fools 2019 counter, not a ban
			"battlepass_<campaign>": "campaignProgress.<campaign>.level", // dynamic columns
			battlepass_killingcamp: "stats.battlepassKillingCamp",
			battlepass_tourofdestruction: "stats.battlepassTourOfDestruction",
			bio: "bio",
			botchat: "gameSettings.botChat",
			boxed: "settings.boxed",
			challengenotifications: "gameSettings.challengeNotifications",
			chatprefix: "gameSettings.chatPrefix", // never a real column (buggy $$ reference)
			class: null, // dropped: lives on heartbeat_players (servers package)
			coin_summerwar2017: "stats.coinSummerWar2017",
			connectnotifications: "gameSettings.connectNotifications",
			country: "country",
			currency: "credits", // DECIMAL dollars → integer cents (× 100, rounded)
			customurl: "customUrl", // empty → unset
			daily: "daily.lastDaily",
			dailycomment: "daily.comment",
			dailyforumcomment: "daily.forumComment",
			dailyforumreact: "daily.forumReact",
			dailyforumthread: "daily.forumThread",
			dailylike: "daily.like",
			dailypost: "daily.post",
			dailytokens: "tokens",
			dailyvisit: "daily.visit",
			dark: "settings.dark",
			dark_sidebar: "settings.darkSidebar",
			deaths: "stats.deaths",
			description: "statusText",
			dropgems: "gameSettings.dropGems",
			droplucky: "gameSettings.dropLucky",
			dropxp: "gameSettings.dropXp",
			email: "contactEmail",
			gems: "gems",
			globalchat: "gameSettings.globalChat",
			helpmenu: "gameSettings.helpMenu",
			hidechat: "gameSettings.hideChat",
			hideeffects: "gameSettings.hideEffects",
			id: "legacyId", // public profile id used by /profiles/<id> and @mentions
			installed: "gameSettings.installed",
			intensity: "settings.intensity",
			inverse_navbar: "settings.inverseNavbar",
			ip: null, // dropped: the last IP the old site saw is not kept (services/retention clears old copies)
			itemnotifications: "gameSettings.itemNotifications",
			jobprogress: "gameSettings.jobProgress",
			jobstats: "gameSettings.jobStats",
			joined: "joinedAt", // 0 (1st-gen account) → unset
			kills: "stats.kills",
			lastplayed: "lastPlayedAt",
			lastseen_web: "lastSeenWebAt",
			levelhud: "gameSettings.levelHud",
			levelhudanimation: "gameSettings.levelHudAnimation",
			levelhudpercent: "gameSettings.levelHudPercent",
			leveltiers: "gameSettings.levelTiers",
			levelupnotifications: "gameSettings.levelUpNotifications",
			loadout_preset: "gameSettings.loadoutPreset",
			logo: "gameSettings.logo",
			luckycoins: "luckycoins",
			maxslots: "maxSlots",
			missionprogress: "gameSettings.missionProgress",
			missions: "gameSettings.missions",
			missionstats: "gameSettings.missionStats",
			mute: "gameSettings.mute",
			name: "name", // also user.name
			namecolor_site: "nameColor",
			navbar: "settings.navbar",
			private: "settings.privateProfile",
			private_inventory: "settings.privateInventory",
			pyrovision: "gameSettings.pyroVision",
			quest_completed: "stats.questsCompleted",
			reanimators: "gameSettings.reanimators",
			reloadconsumable: "gameSettings.reloadConsumable",
			returning: "settings.setupCompleted",
			robotassists: "stats.robotAssists",
			robotdeaths: "stats.robotDeaths",
			robotkills: "stats.robotKills",
			roundnotifications: "gameSettings.roundNotifications",
			rounds_won: "stats.roundsWon",
			score: "score",
			secretkey: "secretKey",
			serverip: "serverIp",
			sessiontime: null, // dropped: lives on heartbeat_players (servers package)
			sh_dodgeball_s2: "stats.shDodgeballS2",
			shortchatprefix: "gameSettings.shortChatPrefix",
			snow: "gameSettings.snow",
			spectators: "gameSettings.spectators",
			speed_db: "stats.speedDodgeball",
			speed_db_s2: "stats.speedDodgeballS2",
			sr_dodgeball: "stats.srDodgeball",
			sr_dodgeball_s2: "stats.srDodgeballS2",
			status: "status", // numeric legacy values (timestamps) → "" (offline)
			steamid: "steamId", // Steam3 → SteamID64
			summerchallenge: "stats.summerChallenge",
			supplyfaucets: "gameSettings.supplyFaucets",
			"swords_<campaign>": "campaignProgress.<campaign>.swords", // dynamic columns
			syncnotifications: "gameSettings.syncNotifications",
			tanknotifications: "gameSettings.tankNotifications",
			targethud: "gameSettings.targetHud",
			targethudcolor: "gameSettings.targetHudColor",
			targethudspawn: "gameSettings.targetHudSpawn",
			theme: "settings.theme",
			thirdperson: "gameSettings.thirdPerson",
			timezone: "settings.timezone",
			tips: "gameSettings.tips",
			tradeurl: "tradeUrl",
			trailcolor: "trailColor",
			trailtype: "trailType",
			unreadnotifications: "gameSettings.unreadNotifications",
			username: "username", // empty → unset
			volume: "gameSettings.volume", // DECIMAL 0.0–1.0 → integer percent
			wavenotifications: "gameSettings.waveNotifications",
			weekly_5h: "weekly.h5",
			weekly_15h: "weekly.h15",
			weekly_30h: "weekly.h30",
		},
		model: "Profile",
		notes:
			"Unix INT timestamps → Date (0 → unset). A Better Auth `user` row is created lazily on first Steam sign-in (ensureProfile attaches by steamId).",
		refs: {},
	},
};
