// Work package: core (foundation). Shared by every other package.
import { COLOURED_GEM_CURRENCIES } from "@hype/contracts/coloured-gem-rules";
import { PUSH_CATEGORIES } from "@hype/contracts/push";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { banSourceFields, indexBanSchema } from "./ban-indexes";
import { flairLoadoutSchema } from "./flair";
import { gameSettingsSchema } from "./game-settings";
import { indexLedgerEntrySchema } from "./ledger-indexes";
import { notificationPrefsSchema } from "./notification-prefs";
import { indexProfileSchema } from "./profile-indexes";
import {
	avatarChoiceSchema,
	birthdaySchema,
	launcherSettingsSchema,
	plusEndSchema,
	rebirthSchema,
	serverPresetSchema,
	siteSettingsSchema,
	statsSchema,
	weeklySchema,
} from "./profile-parts";
import { wardrobeLoadoutSchema } from "./wardrobe";

export {
	coreLegacyTableMap,
	type LegacyTableMapping,
	legacyBanTransform,
} from "./core-legacy-map";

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
	"tickets",
	"tokens",
] as const;
export type Currency = (typeof CURRENCY_FIELDS)[number];
/** What a ledger row can hold. Coloured gems (#184) are no `Currency`: no shop, trade or gift takes them. */
export const LEDGER_CURRENCY_FIELDS = [
	...CURRENCY_FIELDS,
	...COLOURED_GEM_CURRENCIES,
] as const;
export type LedgerCurrencyField = (typeof LEDGER_CURRENCY_FIELDS)[number];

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
		steamGroup: { type: Date }, // new (#154): Steam group reward, per UTC day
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
		/** Titan+ colour of the chat prefix in game, six hex digits (#373). */
		chatPrefixColor: { default: "", type: String },
		/** Titan+ rainbow colours of the chat message, name and tag (#168). */
		chatRainbowMessage: { default: false, type: Boolean },
		chatRainbowName: { default: false, type: Boolean },
		chatRainbowTag: { default: false, type: Boolean },
		country: { default: "", type: String }, // country

		// Balances (see LEDGER_CURRENCY_FIELDS) — mutate ONLY via @hype/db/lib/wallet
		bluegems: { default: 0, min: 0, type: Number }, // new: coloured gems (#184), earned by playing
		greengems: { default: 0, min: 0, type: Number },
		redgems: { default: 0, min: 0, type: Number },
		yellowgems: { default: 0, min: 0, type: Number },
		credits: { default: 0, min: 0, type: Number }, // currency (DECIMAL dollars → integer cents)
		customTitle: { default: "", type: String }, // admintag
		/** Titan+ tags of one team (#369); empty for the shared one. */
		customTitleBlu: { default: "", type: String },
		customTitleBluColor: { default: "", type: String },
		customTitleColor: { default: "", type: String }, // admincolor
		customTitleRed: { default: "", type: String },
		customTitleRedColor: { default: "", type: String },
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
		gemsWithdrawable: { min: 0, type: Number }, // new: the part of `gems` that can leave as TF2 items (lib/gem-parts.ts); absent until counted
		/** (new) A used Golden Key waiting for the next chest (#1050); unset when that chest opens. */
		goldenKeyAt: { required: false, type: Date },
		// A write lock, never read: two market listings at once by one player conflict, so no
		// shelf is taken twice (market/shelves.ts).
		listingWrites: { required: false, type: Number },
		joinedAt: { default: Date.now, type: Date }, // joined
		/** Titan+ message in game chat when they join a server (#375). */
		joinMessage: { default: "", type: String },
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
		/** (new) When the last monthly Titan+ chest was given (#371, services/commerce/plus-chest). */
		plusChestAt: { required: false, type: Date },
		/** (new) Each time staff ended Titan+ early, for the loyalty crest (profile-parts.ts). */
		plusEnds: { default: undefined, type: [plusEndSchema] },
		plusUntil: { type: Date }, // role.flags 'r' + role.expire (Titan+)
		/** Last write per Titan+ customisation key (customTitle, trailType, …) for game LWW (§9.3). */
		plusUpdatedAt: { default: () => new Map(), of: Date, type: Map },
		rebirth: { required: false, type: rebirthSchema }, // new: level resets (profile-parts.ts)
		score: { default: 0, type: Number }, // score (lifetime XP; a rebirth never lowers it)
		secretKey: { select: false, type: String }, // secretkey (per-user API key, regenerate_key.php)
		/** (new) "New" badge ids this account has opened; add-only, capped (services/core/seen-badges). */
		seenBadges: { default: () => [], type: [String] },
		serverIp: { default: "", type: String }, // serverip
		/** (new) Loadout preset per game server id (#169); absent until the player ties one to a server. */
		serverPresets: { of: serverPresetSchema, required: false, type: Map },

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
		tickets: { default: 0, min: 0, type: Number }, // new: reward tickets (#1827)
		tokens: { default: 0, min: 0, type: Number }, // dailytokens
		tradeUrl: { default: "", type: String }, // tradeurl
		trailColor: { default: "", type: String }, // trailcolor
		targetHudStatus: { max: 3, min: 0, type: Number }, // (new) Titan+ target HUD status, 0 the worn title
		trailType: { default: 0, max: 3, min: 0, type: Number }, // trailtype (0 Disabled, 1 Solid, 2 Thick Outline, 3 Thin Outline)
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
		username: { trim: true, type: String }, // username (custom handle)
		/** Worn Wardrobe item ids (./wardrobe.ts wardrobeLoadoutSchema); absent when nothing is worn. */
		wardrobe: { required: false, type: wardrobeLoadoutSchema },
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
		currency: { enum: LEDGER_CURRENCY_FIELDS, required: true, type: String },
		delta: { required: true, type: Number },
		gemsWithdrawable: { type: Number }, // gem rows: how much of `delta` is withdrawable gems (lib/gem-parts.ts)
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
// A player's list pages by (createdAt, _id), whole, unread or by category. The
// category one ends in `read`, so the counts per category read no rows.
notificationSchema.index({ recipientId: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipientId: 1, read: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ recipientId: 1, viewed: 1 });
notificationSchema.index({
	recipientId: 1,
	category: 1,
	createdAt: -1,
	_id: -1,
	read: 1,
});
notificationSchema.index({ recipientId: 1, _id: -1 });
// Retention sweep (apps/server services/retention): oldest first, up to its cutoff.
notificationSchema.index({ createdAt: 1, _id: 1 });
// The notifications of a post and its comments, which go when it is deleted.
notificationSchema.index(
	{ "payload.postId": 1 },
	{ partialFilterExpression: { "payload.postId": { $exists: true } } }
);
// The same for a forum thread and its replies.
notificationSchema.index(
	{ "payload.threadId": 1 },
	{ partialFilterExpression: { "payload.threadId": { $exists: true } } }
);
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
		discordUserId: { type: String }, // (new) Discord account the ban came from or was last put on
		discordSentTo: { default: undefined, type: [String] }, // (new) every Discord account a site ban was put on
		discordBannedAt: { type: Date }, // (new) when the community Discord got the ban
		discordLiftedAt: { type: Date }, // (new) when the Discord side was lifted (either way)
		expiresAt: { type: Date }, // date + length (unset when permanent)
		lengthSeconds: { default: 0, min: 0, type: Number }, // length (0 = permanent)
		permanent: { default: false, type: Boolean }, // length = 0
		reason: { default: "", type: String }, // reason
		revokedAt: { type: Date }, // (new) unban
		servers: { default: undefined, type: [String] }, // (new) unset/["*"]: every server and the site; else game servers only (@hype/db/lib/server-scope)
		revokedById: { ref: "User", type: ObjectId }, // (new) staff member who lifted it (website unban)
		...banSourceFields, // reportNumber, sbppId: where the ban came from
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
