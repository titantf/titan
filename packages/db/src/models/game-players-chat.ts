// Game domain models: players-chat — owned by the players-chat game domain
// (docs/game/ARCHITECTURE.md §15.2).
//
// - GamePlayerSocial: one document per player with the social flags and caches
//   the game needs (legacy `user.discord_invited`, `youtube_id`, `twitch_id`;
//   the rank cache behind `social.rank`). The creator tag is set by titan.tf
//   itself (an approved sponsorship or a staff edit, `players-chat/creator.ts`).
// - GamePlaytimeDay: seconds connected per player, UTC day and team, written by
//   the `playtime:*` counter handler. Weekly/monthly hours and the weekly
//   rewards are computed from these buckets (legacy summed `disconnect.sessiontime`).
//   TTL: 40 days after the day.
import { CREATOR_SOURCES } from "@hype/contracts/creator-limits";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* GamePlayerSocial                                                            */
/* -------------------------------------------------------------------------- */
const gamePlayerSocialSchema = new Schema(
	{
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
/* GamePlaytimeDay                                                             */
/* -------------------------------------------------------------------------- */
const gamePlaytimeDaySchema = new Schema(
	{
		/** Seconds flagged AFK (a subset of the team seconds). */
		afk: { default: 0, min: 0, type: Number },
		blu: { default: 0, min: 0, type: Number },
		/** UTC day `YYYY-MM-DD` of the event's receive time. */
		day: { required: true, type: String },
		/** TTL (40 days after the day). */
		expiresAt: { required: true, type: Date },
		red: { default: 0, min: 0, type: Number },
		spectator: { default: 0, min: 0, type: Number },
		steamId: { required: true, type: String },
		/** red + blu + spectator (capped at 86 400 per day). */
		total: { default: 0, min: 0, type: Number },
		userId: { ref: "User", type: ObjectId },
	},
	{ collection: "game_playtime_days", versionKey: false }
);
gamePlaytimeDaySchema.index({ steamId: 1, day: -1 }, { unique: true });
gamePlaytimeDaySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GamePlaytimeDayModel = defineModel(
	"GamePlaytimeDay",
	gamePlaytimeDaySchema
);
export type GamePlaytimeDay = InferSchemaType<typeof gamePlaytimeDaySchema>;
