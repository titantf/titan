// Work package: chat
//
// Chat, emotes, weddings/couples.
//
// Legacy tables: chat, emote, emote_favourite, weddings_marriages,
// weddings_proposals. Legacy unix INT timestamps become
// `Date`; legacy Steam3 steamids become SteamID64 strings (`steamId`) plus an
// ObjectId user ref where the row belongs to a site user.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import type { LegacyTableEntry } from "../lib/legacy-table-map";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Case-insensitive collation (legacy MySQL `*_ci` columns). */
const CI_COLLATION = { locale: "en", strength: 2 } as const;

/** Channel id of the cross-server global chat (legacy `chat.ip = 'global'`). */
export const GLOBAL_CHAT_CHANNEL = "global";

/** A player a line mentions (titantf/titan#1568): the server decided who. */
const chatMentionSchema = new Schema(
	{
		/** Characters of `message` it takes, "@" included. */
		length: { required: true, type: Number },
		/** The player is told about this line (limits, blocks: once per line). */
		notify: { default: false, type: Boolean },
		/** Place of the "@" in `message`. */
		start: { required: true, type: Number },
		steamId: { required: true, type: String },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* ChatMessage — legacy `chat` (cross-server + web chat log).                  */
/* Written by game servers (in-game chat) and by the website (web = true).     */
/* -------------------------------------------------------------------------- */
const chatMessageSchema = new Schema(
	{
		...legacyField, // id
		/**
		 * The phrase of a chat bubble (new; titantf/titan#1776): kept for
		 * moderation, left out of every chat. Missing on chat lines.
		 */
		bubble: { type: Boolean },
		/** Server "ip:port" the message belongs to, or "global" (legacy `ip`). */
		channel: { required: true, trim: true, type: String },
		createdAt: { default: Date.now, required: true, type: Date }, // date
		/**
		 * Lines from the Discord chat channel only (new; titantf/titan#194): the
		 * writer's name there. Its presence marks the line as one from Discord,
		 * so it is never sent back.
		 */
		discordName: { type: String },
		/**
		 * Their Discord username, only on lines of somebody who does not show as
		 * a player, and only when it is not the name itself (titantf/titan#2003).
		 */
		discordUsername: { type: String },
		/** Sent to the global channel (legacy `global`). */
		global: { default: false, type: Boolean },
		map: { default: "", type: String }, // map
		/**
		 * The players the line mentions, set on every new line with an "@" (empty
		 * when it names nobody). Missing on lines without one and on older lines.
		 */
		mentions: { default: undefined, type: [chatMentionSchema] },
		/** Plain text; never HTML. `:emote:` tokens are resolved at render time. */
		message: { default: "", type: String }, // message
		/** Display name of the server at send time, "Global", "Discord" or "Unknown" (legacy `server`). */
		serverName: { default: "", type: String }, // server
		/** Or "discord:<hash>" for a Discord member who is not shown as a player. */
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		/**
		 * Global game lines only: the line as the sending server's chat drew it
		 * (SayText2 colour codes, new; titantf/titan#813). Relayed to the other
		 * game servers as it is; the website shows `message`.
		 */
		styled: { type: String },
		/**
		 * Team chat of a game server (new; titantf/titan#2805): staff read it,
		 * no public chat shows it. Missing on every other line and on team lines
		 * from before it was stored.
		 */
		teamOnly: { type: Boolean },
		/** Author's site user, when known (game-server rows may predate a site account). */
		userId: { ref: "User", type: ObjectId },
		/** Sent from the website (legacy `web`). */
		web: { default: false, type: Boolean },
	},
	{ collection: "chat_messages", versionKey: false }
);
chatMessageSchema.plugin(legacyPlugin);
chatMessageSchema.index({ channel: 1, _id: -1 }); // per-channel history / polling
chatMessageSchema.index({ steamId: 1, createdAt: -1 });
// Retention sweep (apps/server services/retention): oldest first, up to its cutoff.
chatMessageSchema.index({ createdAt: 1, _id: 1 });
// Lines naming a player (account export and deletion); few lines have one.
chatMessageSchema.index({ "mentions.steamId": 1 }, { sparse: true });

export const ChatMessageModel = defineModel("ChatMessage", chatMessageSchema);
export type ChatMessage = InferSchemaType<typeof chatMessageSchema>;

/* -------------------------------------------------------------------------- */
/* ChatSignal: short-lived live-chat signals that are not messages ("X is      */
/* typing"). Every API process reads them from the change stream, so a signal  */
/* written on one replica reaches the viewers connected to another. Who has a  */
/* server's chat open on the website is kept here too. Rows delete themselves  */
/* (TTL). New; no legacy table.                                                */
/* -------------------------------------------------------------------------- */
/** Seconds a signal row lives before MongoDB's TTL monitor removes it. */
export const CHAT_SIGNAL_TTL_SECONDS = 60;

/**
 * Kind of the signal written first in a transaction whose chat line deletes
 * viewers are not told about (apps/server services/chat/live/quiet-delete.ts).
 * It carries no channel, player or user.
 */
export const QUIET_DELETES_SIGNAL = "quietDeletes";

/**
 * Kind of the signal written when a player blocks or unblocks someone (#1313):
 * `userId` is the blocker, whose open chat streams read their blocks again.
 */
export const BLOCKS_SIGNAL = "blocks";

/**
 * Kind of the row that says a user has a server's chat open on the website
 * (titantf/titan#842): one per user and channel, `createdAt` moves on while
 * it is open. The live chat ignores it; the member lists read it.
 */
export const VIEWING_SIGNAL = "viewing";

/** Kinds about one user in one channel. */
const inChannel = function (this: { kind?: string }) {
	return this.kind === "typing" || this.kind === VIEWING_SIGNAL;
};

const chatSignalSchema = new Schema(
	{
		/** "global" or a server "ip:port" (same ids as `ChatMessage.channel`). */
		channel: { required: inChannel, trim: true, type: String },
		createdAt: { default: Date.now, required: true, type: Date },
		kind: {
			enum: ["typing", QUIET_DELETES_SIGNAL, BLOCKS_SIGNAL, VIEWING_SIGNAL],
			required: true,
			type: String,
		},
		steamId: { required: inChannel, type: String },
		userId: { ref: "User", required: inChannel, type: ObjectId },
	},
	{ collection: "chat_signals", versionKey: false }
);
chatSignalSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: CHAT_SIGNAL_TTL_SECONDS }
);
// Several tabs of one user are one viewer; also the read of a channel's viewers.
chatSignalSchema.index(
	{ channel: 1, userId: 1 },
	{ partialFilterExpression: { kind: VIEWING_SIGNAL }, unique: true }
);

export const ChatSignalModel = defineModel("ChatSignal", chatSignalSchema);
export type ChatSignal = InferSchemaType<typeof chatSignalSchema>;

/* -------------------------------------------------------------------------- */
/* ChatMapChange: a map started on a server (game event `server.map`). The    */
/* server's chat shows it as a marker between the lines, live and in history. */
/* A real change on a public server is also a line in Global (`global`).      */
/* Holds no player data. New; no legacy table.                                */
/* -------------------------------------------------------------------------- */
const chatMapChangeSchema = new Schema(
	{
		/** When the map started (the event's occurrence time). */
		at: { required: true, type: Date },
		/** Server "ip:port" (same ids as `ChatMessage.channel`). */
		channel: { required: true, trim: true, type: String },
		/** steam://connect target of the server (`host[:port]`), set with `global`. */
		connect: { type: String },
		/** Game event id: a resent event is stored once. */
		eventId: { required: true, type: String },
		/** Also a line in the global channel ("<server> changed map to <map>"). */
		global: { type: Boolean },
		map: { required: true, trim: true, type: String },
		/** Display name of the server at the time, set with `global`. */
		serverName: { type: String },
	},
	{ collection: "chat_map_changes", versionKey: false }
);
chatMapChangeSchema.index({ channel: 1, at: -1 });
chatMapChangeSchema.index({ eventId: 1 }, { unique: true });
// The global channel's lines (only the rows marked `global`).
chatMapChangeSchema.index(
	{ at: -1 },
	{ partialFilterExpression: { global: true } }
);

export const ChatMapChangeModel = defineModel(
	"ChatMapChange",
	chatMapChangeSchema
);
export type ChatMapChange = InferSchemaType<typeof chatMapChangeSchema>;

/* -------------------------------------------------------------------------- */
/* ChatMapLine: "is changing to" / "is now on" of a server, printed in the     */
/* chat of the other game servers (titantf/titan#1513). Hidden rows are kept   */
/* so the start of a map finds the change it belongs to. Not a chat message;   */
/* rows delete themselves (TTL). New; no legacy table.                         */
/* -------------------------------------------------------------------------- */
/** Seconds a map line lives before MongoDB's TTL monitor removes it. */
export const CHAT_MAP_LINE_TTL_SECONDS = 30 * 60;

const chatMapLineSchema = new Schema(
	{
		/** When it happened on the server (the event's occurrence time). */
		at: { required: true, type: Date },
		/** Server "ip:port" (same ids as `ChatMessage.channel`). */
		channel: { required: true, trim: true, type: String },
		/** Nobody was playing when the change began. */
		empty: { default: false, type: Boolean },
		map: { required: true, trim: true, type: String },
		/** The second line of a change that was shown: free of the limits. */
		paired: { default: false, type: Boolean },
		phase: { enum: ["changing", "started"], required: true, type: String },
		/** Display name of the server at the time ("" when not public). */
		serverName: { default: "", type: String },
		/** Whether the other servers print it. */
		shown: { default: false, type: Boolean },
	},
	{ collection: "chat_map_lines", versionKey: false }
);
chatMapLineSchema.index({ channel: 1, at: -1 });
chatMapLineSchema.index(
	{ at: 1 },
	{ expireAfterSeconds: CHAT_MAP_LINE_TTL_SECONDS }
);

export const ChatMapLineModel = defineModel("ChatMapLine", chatMapLineSchema);
export type ChatMapLine = InferSchemaType<typeof chatMapLineSchema>;

/* -------------------------------------------------------------------------- */
/* ChatQuotaLock — per-user lock document used to serialise quota-limited      */
/* writes (emote creation limit) inside transactions. New; no legacy table.    */
/* -------------------------------------------------------------------------- */
const chatQuotaLockSchema = new Schema(
	{
		key: { required: true, type: String }, // e.g. "emote.create"
		userId: { ref: "User", required: true, type: ObjectId },
		version: { default: 0, type: Number },
	},
	{ collection: "chat_quota_locks", versionKey: false }
);
chatQuotaLockSchema.index({ key: 1, userId: 1 }, { unique: true });

export const ChatQuotaLockModel = defineModel(
	"ChatQuotaLock",
	chatQuotaLockSchema
);
export type ChatQuotaLock = InferSchemaType<typeof chatQuotaLockSchema>;

/* -------------------------------------------------------------------------- */
/* Emote — legacy `emote` (custom :name: emotes).                              */
/* -------------------------------------------------------------------------- */
/** A player's new emote waits (`pending`) until staff approve it (#529). */
const EMOTE_STATUSES = ["approved", "pending"] as const;

const emoteSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, required: true, type: Date }, // date
		/** Creator (legacy `steamid`). Optional only for imported rows whose user is unknown. */
		creatorId: { ref: "User", type: ObjectId },
		description: { default: "", type: String }, // description (plain text)
		image: { required: true, type: String }, // image (https URL)
		/** Alphanumeric trigger used as `:name:` (unique, case-insensitive). */
		name: { required: true, trim: true, type: String }, // name
		/** New: older rows have no status and count as approved. */
		status: { default: "approved", enum: EMOTE_STATUSES, type: String },
		steamId: { required: true, type: String }, // steamid (creator, SteamID64)
	},
	{ collection: "emotes", versionKey: false }
);
emoteSchema.plugin(legacyPlugin);
emoteSchema.index({ name: 1 }, { collation: CI_COLLATION, unique: true });
emoteSchema.index({ creatorId: 1, createdAt: -1 });

export const EmoteModel = defineModel("Emote", emoteSchema);
export type Emote = InferSchemaType<typeof emoteSchema>;

/** Filter: emotes everybody may see and use. */
export const EMOTE_APPROVED = { status: { $ne: "pending" } } as const;
/** Filter: emotes waiting for staff. */
export const EMOTE_WAITING = { status: "pending" } as const;

/** Collation matching the unique `name` index (use for name lookups). */
export const EMOTE_NAME_COLLATION = CI_COLLATION;

/* -------------------------------------------------------------------------- */
/* EmoteFavourite — legacy `emote_favourite`.                                  */
/* -------------------------------------------------------------------------- */
const emoteFavouriteSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, required: true, type: Date }, // date
		emoteId: { ref: "Emote", required: true, type: ObjectId }, // emote
		steamId: { required: true, type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → user
	},
	{ collection: "emote_favourites", versionKey: false }
);
emoteFavouriteSchema.plugin(legacyPlugin);
emoteFavouriteSchema.index({ emoteId: 1, userId: 1 }, { unique: true });
emoteFavouriteSchema.index({ userId: 1, createdAt: -1 });

export const EmoteFavouriteModel = defineModel(
	"EmoteFavourite",
	emoteFavouriteSchema
);
export type EmoteFavourite = InferSchemaType<typeof emoteFavouriteSchema>;

/* -------------------------------------------------------------------------- */
/* Marriage — legacy `weddings_marriages`. The only source of truth of the     */
/* built-in weddings (#764): titan-chat's game events social.propose/accept/   */
/* divorce and the `couple:*` counters (services/chat/weddings.ts), read by    */
/* /couples, the profile couple card and the in-game `!couples` menu.          */
/* Legacy had no PK: legacyId = "<source Steam3>|<target Steam3>".             */
/* -------------------------------------------------------------------------- */
const marriageSchema = new Schema(
	{
		...legacyField, // (source_id, target_id)
		/** Couple score (earned when either partner eliminates players). */
		score: { default: 0, type: Number }, // score
		/** Seconds both partners were in game on the same server (#764; not in legacy). */
		seconds: { default: 0, type: Number },
		since: { default: Date.now, required: true, type: Date }, // timestamp
		sourceSteamId: { required: true, type: String }, // source_id (partner 1, SteamID64)
		sourceUserId: { ref: "User", type: ObjectId },
		targetSteamId: { required: true, type: String }, // target_id (partner 2, SteamID64)
		targetUserId: { ref: "User", type: ObjectId },
	},
	{ collection: "marriages", timestamps: true }
);
marriageSchema.plugin(legacyPlugin);
marriageSchema.index({ score: -1, _id: 1 });
// Couples page "Newest couples" and "Together longest".
marriageSchema.index({ since: -1, _id: -1 });
marriageSchema.index({ sourceSteamId: 1 }, { unique: true });
marriageSchema.index({ targetSteamId: 1 }, { unique: true });

export const MarriageModel = defineModel("Marriage", marriageSchema);
export type Marriage = InferSchemaType<typeof marriageSchema>;

/* -------------------------------------------------------------------------- */
/* MarriageProposal — legacy `weddings_proposals` (titan-chat `!marry`, #764). */
/* Legacy had no PK: legacyId = "<source Steam3>|<target Steam3>".             */
/* -------------------------------------------------------------------------- */
const marriageProposalSchema = new Schema(
	{
		...legacyField, // (source_id, target_id)
		sourceSteamId: { required: true, type: String }, // source_id (proposer)
		sourceUserId: { ref: "User", type: ObjectId },
		targetSteamId: { required: true, type: String }, // target_id (proposed to)
		targetUserId: { ref: "User", type: ObjectId },
	},
	{ collection: "marriage_proposals", timestamps: true }
);
marriageProposalSchema.plugin(legacyPlugin);
marriageProposalSchema.index(
	{ sourceSteamId: 1, targetSteamId: 1 },
	{ unique: true }
);
marriageProposalSchema.index({ targetSteamId: 1 });

export const MarriageProposalModel = defineModel(
	"MarriageProposal",
	marriageProposalSchema
);
export type MarriageProposal = InferSchemaType<typeof marriageProposalSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export const chatLegacyTableMap: Record<string, LegacyTableEntry> = {
	chat: {
		collection: "chat_messages",
		fields: {
			date: "createdAt", // unix ts → Date
			global: "global", // tinyint → boolean
			id: "legacyId",
			ip: "channel", // "ip:port" | "global"
			map: "map",
			message: "message", // plain text (legacy stored raw and echoed unescaped)
			server: "serverName",
			steamid: "steamId", // Steam3 → SteamID64; also resolved to userId
			web: "web", // tinyint → boolean
		},
		model: "ChatMessage",
		refs: { steamid: "User" },
	},
	emote: {
		collection: "emotes",
		fields: {
			date: "createdAt", // unix ts → Date
			description: "description", // legacy "\\n" escapes → "\n", plain text
			id: "legacyId",
			image: "image", // http:// URLs should be upgraded to https on import
			name: "name", // colons stripped
			steamid: "steamId", // Steam3 → SteamID64; also resolved to creatorId
		},
		model: "Emote",
		refs: { steamid: "User" },
	},
	emote_favourite: {
		collection: "emote_favourites",
		fields: {
			date: "createdAt", // unix ts → Date
			emote: "emoteId", // emote.id → Emote._id (via Emote.legacyId); rows of deleted emotes dropped
			id: "legacyId",
			steamid: "steamId", // Steam3 → SteamID64; also resolved to userId
		},
		model: "EmoteFavourite",
		refs: { emote: "Emote", steamid: "User" },
	},
	weddings_marriages: {
		collection: "marriages",
		fields: {
			score: "score",
			source_id: "sourceSteamId", // Steam3 (or SteamID2, see tools/convert.php) → SteamID64; also sourceUserId
			target_id: "targetSteamId", // → SteamID64; also targetUserId
			timestamp: "since", // unix ts → Date
		},
		model: "Marriage",
		refs: { source_id: "User", target_id: "User" },
	},
	weddings_proposals: {
		collection: "marriage_proposals",
		fields: {
			source_id: "sourceSteamId", // → SteamID64; also sourceUserId
			target_id: "targetSteamId", // → SteamID64; also targetUserId
		},
		model: "MarriageProposal",
		refs: { source_id: "User", target_id: "User" },
	},
};
