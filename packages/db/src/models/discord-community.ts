// Work package: discord community
//
// Small books for the community Discord server: which linked players the bot
// keeps roles for and when each one is looked at next, which roles it made
// itself, how many credits each player got for being active there on a day, how
// far global chat is posted in its channel, and which messages have a post on
// the starboard.
// All stay empty while the parts that fill them are off.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * One row per Discord account that may hold a role from the bot. It outlives
 * the link on purpose: after an unlink it is what is left to take the roles
 * back by, and it goes once Discord says they are gone.
 */
const discordRoleStateSchema = new Schema(
	{
		discordId: { required: true, type: String, unique: true },
		/** When the bot compares this member's roles again. */
		nextAt: { required: true, type: Date },
		/**
		 * The bot's last report: when, how it went (ok, absent from the server,
		 * failed) and how many managed roles the member held. Read by the
		 * Titan+ page's Discord row (titantf/titan#964).
		 */
		checkedAt: { type: Date },
		held: { min: 0, type: Number },
		outcome: { enum: ["ok", "absent", "failed"], type: String },
	},
	{ collection: "discord_role_states", timestamps: true, versionKey: false }
);
discordRoleStateSchema.index({ nextAt: 1 });

export const DiscordRoleStateModel = defineModel(
	"DiscordRoleState",
	discordRoleStateSchema
);
export type DiscordRoleState = InferSchemaType<typeof discordRoleStateSchema>;

/**
 * One row per Maniac title (#779) whose role the bot makes itself, written
 * when the role is first asked for (`createdAt`). The bot touches no role that
 * is not here or in DISCORD_ROLE_RULES.
 */
const discordManiacRoleSchema = new Schema(
	{
		/** Id of the title: "orange", "scout", "titan". */
		title: { required: true, type: String, unique: true },
		/** The role in Discord; missing until the bot made it. */
		roleId: { type: String },
		/** When the bot last saw the role. */
		checkedAt: { type: Date },
		/** Deleted in Discord: not given any more, and not made again. */
		goneAt: { type: Date },
	},
	{ collection: "discord_maniac_roles", timestamps: true, versionKey: false }
);

export const DiscordManiacRoleModel = defineModel(
	"DiscordManiacRole",
	discordManiacRoleSchema
);
export type DiscordManiacRole = InferSchemaType<typeof discordManiacRoleSchema>;

/**
 * How far the bot has posted global chat in the Discord channel: one row, id
 * "global". A bot that restarted goes on from here (titantf/titan#3493).
 */
const discordChatPlaceSchema = new Schema(
	{
		_id: { required: true, type: String },
		/** Id of the newest chat line that is posted. */
		lastId: { required: true, type: String },
	},
	{ collection: "discord_chat_places", versionKey: false }
);

export const DiscordChatPlaceModel = defineModel(
	"DiscordChatPlace",
	discordChatPlaceSchema
);
export type DiscordChatPlace = InferSchemaType<typeof discordChatPlaceSchema>;

/**
 * One row per Discord message that got a post on the starboard, so a restarted
 * bot does not post it again (titantf/titan#4198).
 */
const discordStarPostSchema = new Schema(
	{
		messageId: { required: true, type: String, unique: true },
		/** The bot's post; null once staff deleted it, and it stays deleted. */
		postId: { default: null, type: String },
	},
	{ collection: "discord_star_posts", timestamps: true, versionKey: false }
);

export const DiscordStarPostModel = defineModel(
	"DiscordStarPost",
	discordStarPostSchema
);
export type DiscordStarPost = InferSchemaType<typeof discordStarPostSchema>;

/** The day's books are dropped this long after they were opened. */
export const DISCORD_ACTIVITY_TTL_SECONDS = 3 * 24 * 60 * 60;

/**
 * One player's activity credits of one UTC day. Unique per website account
 * and per Discord account, so moving a link to another account on the same day
 * cannot earn the daily amount twice.
 */
const discordActivityDaySchema = new Schema(
	{
		/** Credits given so far, in cents. */
		cents: { default: 0, required: true, type: Number },
		/** YYYY-MM-DD, UTC. */
		day: { required: true, type: String },
		discordId: { required: true, type: String },
		/** The five minute slots already paid for. */
		slots: { default: [], type: [Number] },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "discord_activity_days", timestamps: true, versionKey: false }
);
discordActivityDaySchema.index({ userId: 1, day: 1 }, { unique: true });
discordActivityDaySchema.index({ discordId: 1, day: 1 }, { unique: true });
discordActivityDaySchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: DISCORD_ACTIVITY_TTL_SECONDS }
);

export const DiscordActivityDayModel = defineModel(
	"DiscordActivityDay",
	discordActivityDaySchema
);
export type DiscordActivityDay = InferSchemaType<
	typeof discordActivityDaySchema
>;
