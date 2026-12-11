// Work package: chat
//
// Chat, emotes, LFG, weddings/couples.
//
// Legacy tables: chat, emote, emote_favourite, lfg, lfg_tag,
// weddings_marriages, weddings_proposals. Legacy unix INT timestamps become
// `Date`; legacy Steam3 steamids become SteamID64 strings (`steamId`) plus an
// ObjectId user ref where the row belongs to a site user.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import type { LegacyTableEntry } from "../lib/legacy-table-map";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Case-insensitive collation (legacy MySQL `*_ci` columns). */
const CI_COLLATION = { locale: "en", strength: 2 } as const;

/** Channel id of the cross-server global chat (legacy `chat.ip = 'global'`). */
export const GLOBAL_CHAT_CHANNEL = "global";

/* -------------------------------------------------------------------------- */
/* ChatMessage — legacy `chat` (cross-server + web chat log).                  */
/* Written by game servers (in-game chat) and by the website (web = true).     */
/* -------------------------------------------------------------------------- */
const chatMessageSchema = new Schema(
	{
		...legacyField, // id
		/** Server "ip:port" the message belongs to, or "global" (legacy `ip`). */
		channel: { required: true, trim: true, type: String },
		createdAt: { default: Date.now, required: true, type: Date }, // date
		/** Sent to the global channel (legacy `global`). */
		global: { default: false, type: Boolean },
		map: { default: "", type: String }, // map
		/** Plain text; never HTML. `:emote:` tokens are resolved at render time. */
		message: { default: "", type: String }, // message
		/** Display name of the server at send time, "Global" or "Unknown" (legacy `server`). */
		serverName: { default: "", type: String }, // server
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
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

export const ChatMessageModel = defineModel("ChatMessage", chatMessageSchema);
export type ChatMessage = InferSchemaType<typeof chatMessageSchema>;

/* -------------------------------------------------------------------------- */
/* ChatSignal: short-lived live-chat signals that are not messages ("X is      */
/* typing"). Every API process reads them from the change stream, so a signal  */
/* written on one replica reaches the viewers connected to another. Rows       */
/* delete themselves (TTL). New; no legacy table.                              */
/* -------------------------------------------------------------------------- */
/** Seconds a signal row lives before MongoDB's TTL monitor removes it. */
export const CHAT_SIGNAL_TTL_SECONDS = 60;

/**
 * Kind of the signal written first in a transaction whose chat line deletes
 * viewers are not told about (apps/server services/chat/live/quiet-delete.ts).
 * It carries no channel, player or user.
 */
export const QUIET_DELETES_SIGNAL = "quietDeletes";

const isTyping = function (this: { kind?: string }) {
	return this.kind === "typing";
};

const chatSignalSchema = new Schema(
	{
		/** "global" or a server "ip:port" (same ids as `ChatMessage.channel`). */
		channel: { required: isTyping, trim: true, type: String },
		createdAt: { default: Date.now, required: true, type: Date },
		kind: {
			enum: ["typing", QUIET_DELETES_SIGNAL],
			required: true,
			type: String,
		},
		steamId: { required: isTyping, type: String },
		userId: { ref: "User", required: isTyping, type: ObjectId },
	},
	{ collection: "chat_signals", versionKey: false }
);
chatSignalSchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: CHAT_SIGNAL_TTL_SECONDS }
);

export const ChatSignalModel = defineModel("ChatSignal", chatSignalSchema);
export type ChatSignal = InferSchemaType<typeof chatSignalSchema>;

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
		steamId: { required: true, type: String }, // steamid (creator, SteamID64)
	},
	{ collection: "emotes", versionKey: false }
);
emoteSchema.plugin(legacyPlugin);
emoteSchema.index({ name: 1 }, { collation: CI_COLLATION, unique: true });
emoteSchema.index({ creatorId: 1, createdAt: -1 });

export const EmoteModel = defineModel("Emote", emoteSchema);
export type Emote = InferSchemaType<typeof emoteSchema>;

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
/* LfgParty — legacy `lfg` + `lfg_tag` (tags embedded).                        */
/* -------------------------------------------------------------------------- */
const lfgPartySchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, required: true, type: Date }, // date
		description: { default: "", type: String }, // description (plain text)
		leaderId: { ref: "User", required: true, type: ObjectId }, // steamid → user
		/** Players needed, 2–32. */
		players: { default: 5, max: 32, min: 2, required: true, type: Number }, // players
		steamId: { required: true, type: String }, // steamid (leader, SteamID64)
		/** Legacy `lfg_tag` rows (party_id → this party). */
		tags: { default: [], type: [String] },
		title: { required: true, trim: true, type: String }, // title
		voice: { default: false, type: Boolean }, // voice
	},
	{ collection: "lfg_parties", versionKey: false }
);
lfgPartySchema.plugin(legacyPlugin);
// Parties are listed for 6 h (chat LFG_VISIBLE_MS); purge a day after creation.
lfgPartySchema.index({ createdAt: -1 }, { expireAfterSeconds: 86_400 });
lfgPartySchema.index({ leaderId: 1, createdAt: -1 });

export const LfgPartyModel = defineModel("LfgParty", lfgPartySchema);
export type LfgParty = InferSchemaType<typeof lfgPartySchema>;

/* -------------------------------------------------------------------------- */
/* Marriage — legacy `weddings_marriages`. Written by the game events          */
/* social.wedding / social.divorce / social.coupleScore (titan-chat relays the */
/* weddings plugin; services/chat/couples.ts `recordMarriage` & co.).          */
/* Legacy had no PK: legacyId = "<source Steam3>|<target Steam3>".             */
/* -------------------------------------------------------------------------- */
const marriageSchema = new Schema(
	{
		...legacyField, // (source_id, target_id)
		/** Couple score (earned when either partner eliminates players). */
		score: { default: 0, type: Number }, // score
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
/* MarriageProposal — legacy `weddings_proposals` (written by the game plugin).*/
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
	lfg: {
		collection: "lfg_parties",
		fields: {
			date: "createdAt", // unix ts → Date
			description: "description",
			id: "legacyId",
			players: "players", // clamp to 2..32
			steamid: "steamId", // Steam3 → SteamID64; also resolved to leaderId
			title: "title",
			voice: "voice", // tinyint → boolean
		},
		model: "LfgParty",
		refs: { steamid: "User" },
	},
	lfg_tag: {
		collection: "lfg_parties",
		embedIn: { model: "LfgParty", parentKey: "party_id", path: "tags" },
		fields: {
			party_id: null, // embedded: selects the LfgParty whose legacyId = party_id
			tag: "tags", // pushed into LfgParty.tags
		},
		model: "LfgParty",
		refs: { party_id: "LfgParty" },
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
