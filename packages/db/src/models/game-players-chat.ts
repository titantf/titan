// Game domain models: players-chat — owned by the players-chat game domain
// (docs/game/ARCHITECTURE.md §15.2).
//
// - GamePlayerSocial: one document per player with the social flags and caches
//   the game needs (legacy `user.discord_invited`, `youtube_id`, `twitch_id`;
//   the rank cache behind `social.rank`). The creator tag is set by titan.tf
//   itself (an approved sponsorship or a staff edit, `players-chat/creator.ts`).
//   `battleStreak`: days of play and kills in a row (#151, `battle-streak.ts`).
// - GamePlayerLook: the last look (worn cosmetics) per player and class, from
//   `players.look`, behind the profile's "Worn in game" card; `hidden` is the
//   player's own switch.
// - GamePlaytimeDay: seconds connected per player, UTC day and team, written by
//   the `playtime:*` counter handler. Weekly/monthly hours and the weekly
//   rewards are computed from these buckets (legacy summed `disconnect.sessiontime`).
//   `modes` and `classes` split the active seconds for the Maniac titles (#779).
//   `active`, `kills` and `robots` are the part that counts for the battle
//   streak (#151).
//   TTL: 40 days after the day.
import { CREATOR_SOURCES } from "@hype/contracts/creator-limits";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* GamePlayerSocial                                                            */
/* -------------------------------------------------------------------------- */
const gamePlayerSocialSchema = new Schema(
	{
		/** Missing on documents from before it: no streak. */
		battleStreak: {
			/** The last UTC day (`YYYY-MM-DD`) that counted. */
			day: { default: "", type: String },
			/** Days in a row up to and including `day`. */
			days: { default: 0, min: 0, type: Number },
		},
		/** First time the content-distributor server saw the player (legacy `installed`). */
		contentInstalledAt: { default: null, type: Date },
		creator: {
			/** When the tag last changed. */
			setAt: { default: null, type: Date },
			/** Staff user who made the change (the approver of a sponsorship). */
			setBy: { default: null, ref: "User", type: ObjectId },
			/** "sponsorship" or "admin"; unset on tags from before (shown as before). */
			source: { default: null, enum: [...CREATOR_SOURCES, null], type: String },
			twitch: { default: "", type: String }, // twitch_id
			youtube: { default: "", type: String }, // youtube_id
		},
		/** When the Discord invite MOTD was shown (legacy `discord_invited`). */
		discordInvitedAt: { default: null, type: Date },
		/** When the game told them about `!invite` after a won mission: once (#2090). */
		inviteToldAt: { default: null, type: Date },
		/** `occurredAt` of the newest applied `players.name` (last-write-wins). */
		nameUpdatedAt: { default: null, type: Date },
		/** Rank cache (10 min) behind `social.rank`. */
		rank: {
			computedAt: { default: null, type: Date },
			country: { default: "", type: String },
			global: { default: 0, type: Number },
			globalTotal: { default: 0, type: Number },
			national: { default: 0, type: Number },
			nationalTotal: { default: 0, type: Number },
		},
		steamId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_player_social", timestamps: true }
);
gamePlayerSocialSchema.index({ steamId: 1 }, { unique: true });

export const GamePlayerSocialModel = defineModel(
	"GamePlayerSocial",
	gamePlayerSocialSchema
);
export type GamePlayerSocial = InferSchemaType<typeof gamePlayerSocialSchema>;

/* -------------------------------------------------------------------------- */
/* GamePlayerLook                                                              */
/* -------------------------------------------------------------------------- */
/** One worn item of a look (also the items of a bounty head, game-casino.ts). */
export const lookItemSchema = new Schema(
	{
		def: { required: true, type: Number },
		effect: Number,
		model: String,
		paint: Number,
		paint2: Number,
		quality: Number,
		style: Number,
	},
	{ _id: false }
);

const classLookSchema = new Schema(
	{
		/** `occurredAt` of the event: an older replay never replaces it. */
		at: { required: true, type: Date },
		items: { default: [], type: [lookItemSchema] },
		team: { enum: ["red", "blu"], required: true, type: String },
	},
	{ _id: false }
);

const gamePlayerLookSchema = new Schema(
	{
		/** The player keeps the card to themselves (only they still see it). */
		hidden: { default: false, type: Boolean },
		/** By class name ("soldier"). */
		looks: { default: {}, of: classLookSchema, type: Map },
		steamId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_player_looks", timestamps: true }
);
gamePlayerLookSchema.index({ steamId: 1 }, { unique: true });

export const GamePlayerLookModel = defineModel(
	"GamePlayerLook",
	gamePlayerLookSchema
);
export type GamePlayerLook = InferSchemaType<typeof gamePlayerLookSchema>;

/* -------------------------------------------------------------------------- */
/* GamePlaytimeDay                                                             */
/* -------------------------------------------------------------------------- */
const gamePlaytimeDaySchema = new Schema(
	{
		/** Seconds on a team, not AFK, on servers where play counts (#151). */
		active: { default: 0, min: 0, type: Number },
		/** Seconds flagged AFK (a subset of the team seconds). */
		afk: { default: 0, min: 0, type: Number },
		blu: { default: 0, min: 0, type: Number },
		/** Seconds on RED or BLU, not AFK, where play counts, by class name (#779). */
		classes: { default: {}, of: Number, type: Map },
		/** UTC day `YYYY-MM-DD` of the event's receive time. */
		day: { required: true, type: String },
		/** TTL (40 days after the day). */
		expiresAt: { required: true, type: Date },
		/** Kills on servers where play counts (#151). */
		kills: { default: 0, min: 0, type: Number },
		/** The same active seconds by mode id, "orange" included (#779). */
		modes: { default: {}, of: Number, type: Map },
		red: { default: 0, min: 0, type: Number },
		/** MvM robots destroyed on servers where play counts (#151). */
		robots: { default: 0, min: 0, type: Number },
		spectator: { default: 0, min: 0, type: Number },
		steamId: { required: true, type: String },
		/** red + blu + spectator (capped at 86 400 per day). */
		total: { default: 0, min: 0, type: Number },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_playtime_days", versionKey: false }
);
gamePlaytimeDaySchema.index({ steamId: 1, day: -1 }, { unique: true });
// The Maniac titles read every player of the last days (#779).
gamePlaytimeDaySchema.index({ day: 1 });
gamePlaytimeDaySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GamePlaytimeDayModel = defineModel(
	"GamePlaytimeDay",
	gamePlaytimeDaySchema
);
export type GamePlaytimeDay = InferSchemaType<typeof gamePlaytimeDaySchema>;
