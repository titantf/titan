// Work package: core (foundation). Shared by every other package.
import { PUSH_CATEGORIES } from "@hype/contracts/push";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { indexBanSchema } from "./ban-indexes";
import { flairLoadoutSchema } from "./flair";
import { gameSettingsSchema } from "./game-settings";
import { indexLedgerEntrySchema } from "./ledger-indexes";
import { notificationPrefsSchema } from "./notification-prefs";
import { indexProfileSchema } from "./profile-indexes";
import {
	avatarChoiceSchema,
	birthdaySchema,
	launcherSettingsSchema,
	rebirthSchema,
	siteSettingsSchema,
	statsSchema,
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

/** Timestamps of the last time each daily reward was collected (legacy unix INTs). */
const dailySchema = new Schema(
	{
		arcade: { type: Date }, // new (#989): first arcade play of the day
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

const profileSchema = new Schema(
	{
		...legacyField, // id (INT AUTO_INCREMENT)

		// Streaks / rewards
		activityStreak: { default: 0, type: Number }, // activity_streak
		avatar: { default: "", type: String }, // avatar (mirrored to User.image); the chosen picture (#434)
		avatarChoice: { required: false, type: avatarChoiceSchema }, // new: Loadout avatar slot (profile-parts.ts)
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
		/**
		 * (new) A used Contract Booster (#1066): progress on the contract run `runId` counts
		 * double until `until`. Left in place after it ends; the next booster overwrites it.
		 */
		contractBoost: {
			required: false,
			type: new Schema(
				{
					runId: { required: true, type: ObjectId },
					until: { required: true, type: Date },
				},
				{ _id: false }
			),
		},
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
		/** (new) A used Golden Key waiting for the next chest (#1050); unset when that chest opens. */
		goldenKeyAt: { required: false, type: Date },
		/**
		 * Write locks bumped in the transaction of each season contract turn-in (flair/season.ts)
		 * and each new market listing (market/shelves.ts): two at once by one player conflict, so
		 * the second counts again (no missed season reward, no shelf taken twice). Nobody reads them.
		 */
		listingWrites: { required: false, type: Number },
		seasonTurnIns: { required: false, type: Number },
		joinedAt: { default: Date.now, type: Date }, // joined
		lastPlayedAt: { type: Date }, // lastplayed
		lastSeenWebAt: { type: Date }, // lastseen_web
		/** (new) Launcher choices that follow the account; absent until the player makes one. */
		launcherSettings: { required: false, type: launcherSettingsSchema },
		luckycoins: { default: 0, min: 0, type: Number }, // luckycoins
		maxSlots: { default: 0, type: Number }, // maxslots (old backpack slots): market shelves now, 100 = 1 shelf (shelvesFromSlots)

		// Identity / display
		name: { default: "", type: String }, // name (Steam persona, mirrored to User.name)
		nameColor: { default: "", type: String }, // namecolor_site
		/** Push notification preferences (new; see notificationPrefsSchema). */
		notificationPrefs: { default: () => ({}), type: notificationPrefsSchema },

		// Membership
		plusUntil: { type: Date }, // role.flags 'r' + role.expire (Titan+)
		/** Last write per Titan+ customisation key (customTitle, trailType, …) for game LWW (§9.3). */
		plusUpdatedAt: { default: () => new Map(), of: Date, type: Map },
		rebirth: { required: false, type: rebirthSchema }, // new: level resets (profile-parts.ts)
		score: { default: 0, type: Number }, // score (lifetime XP; a rebirth never lowers it)
		secretKey: { select: false, type: String }, // secretkey (per-user API key, regenerate_key.php)
		/** (new) "New" badge ids this account has opened; add-only, capped (services/core/seen-badges). */
		seenBadges: { default: () => [], type: [String] },
		serverIp: { default: "", type: String }, // serverip

		settings: { default: () => ({}), type: siteSettingsSchema },
		/** (new) Last write per site and launcher key of the player settings list (services/core/player-settings.ts). */
		settingsUpdatedAt: { required: false, of: Date, type: Map },
		stats: { default: () => ({}), type: statsSchema },

		// Presence
		status: { default: "", type: String }, // status ("Web" or game server name)
		statusText: { default: "", type: String }, // description (settings "status")
		/** (new) The Steam picture while `avatarChoice` shows another; "" until the first choice. */
		steamAvatar: { default: "", type: String },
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
indexProfileSchema(profileSchema);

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
indexLedgerEntrySchema(ledgerEntrySchema);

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
/* Ban — legacy `ban` table (site/game bans, history kept). Active when       */
/* `permanent` or `expiresAt > now`; an all-servers ban is mirrored onto       */
/* User.banned/banReason/banExpires (Better Auth blocks sign-in).              */
/* -------------------------------------------------------------------------- */
const banSchema = new Schema(
	{
		...legacyField, // id
		bannedById: { ref: "User", type: ObjectId }, // (new) moderator who issued the ban
		createdAt: { default: Date.now, type: Date }, // date
		origin: { enum: ["discord"], type: String }, // (new) "discord": made from a community Discord ban (#1361, apps/server services/discord-bans); unset: site or game server
		discordUserId: { type: String }, // (new) Discord account the ban came from or was put on
		discordBannedAt: { type: Date }, // (new) when the community Discord got the ban
		discordLiftedAt: { type: Date }, // (new) when the Discord side was lifted (either way)
		expiresAt: { type: Date }, // date + length (unset when permanent)
		lengthSeconds: { default: 0, min: 0, type: Number }, // length (0 = permanent)
		permanent: { default: false, type: Boolean }, // length = 0
		reason: { default: "", type: String }, // reason
		revokedAt: { type: Date }, // (new) unban
		servers: { default: undefined, type: [String] }, // (new) unset/["*"]: every server and the site; else game servers only (@hype/db/lib/server-scope)
		revokedById: { ref: "User", type: ObjectId }, // (new) staff member who lifted it (website unban)
		sbppId: { type: Number }, // SourceBans++ `bid` of an imported legacy in-game ban; set only by the import (packages/migrate/src/sbpp.ts), which upserts by it
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		userId: { ref: "User", type: ObjectId }, // resolved from steamid (unset if the user never signed in)
	},
	{ collection: "bans", versionKey: false }
);
banSchema.plugin(legacyPlugin);
indexBanSchema(banSchema);

export const BanModel = defineModel("Ban", banSchema);
export type Ban = InferSchemaType<typeof banSchema>;

/* -------------------------------------------------------------------------- */
/* Referral: legacy `referral` table; the model lives in ./referral.          */
/* -------------------------------------------------------------------------- */
export * from "./referral";

/* -------------------------------------------------------------------------- */
/* RoleGrant — legacy `role` table (SourceMod-style admin flags).              */
/* Game servers consume the raw flags verbatim; site role: 'z' root, 'b' admin, 'o' mod (User.role); */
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
		servers: { default: undefined, type: [String] }, // (new) where the flags apply in game; unset/["*"] = every server
		staffSince: { type: Date }, // (new) staff without a break since (#1509); unset for Titan+ only and for roles older than the field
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
			boxed: null, // dropped: "Boxed layout" gave way to "Full width" (9 Dec 2026); boxed players get the default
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
