// Work package: guilds
//
// Player guilds (clans): a named group with a short tag shown next to its
// members' names, as many members as its `seats` (GUILD_BASE_SEATS, bought up
// to GUILD_MAX_SEATS), ranks owner / officer / member. Name, tag and rank
// rules live in @hype/contracts/guilds-limits, every gameplay number in
// @hype/contracts/guilds-rules. New collections only (legacy had an empty,
// unused clan table):
//   guilds          - one row per guild (name, tag, look, join mode, totals)
//   guild_members   - one row per member; `userId` is unique (one guild per player)
//   guild_pending   - open invites (guild -> player) and join requests (player -> guild)
//   guild_invite_log - invites sent and declined, and join requests announced,
//                     kept for the invite rate limits, the re-invite cooldown
//                     and the request notification pause (TTL removes them)
//   guild_contract_weeks - one row per (guild, week): the contracts officers
//                     picked, the pinned one, and the final bars once closed
import {
	GUILD_COLORS,
	GUILD_EMBLEMS,
	GUILD_JOIN_MODES,
	GUILD_PENDING_KINDS,
	GUILD_RANKS,
} from "@hype/contracts/guilds-limits";
import {
	BANNER_PATTERNS,
	BANNER_PATTERNS_EARNED,
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
} from "@hype/contracts/guilds-rules";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Compound index spec with explicit key order (formatters alphabetise object literals). */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

/* -------------------------------------------------------------------------- */
/* Guild                                                                     */
/* -------------------------------------------------------------------------- */
const guildSchema = new Schema(
	{
		/** One of the fixed palette colours (hex). */
		color: { enum: GUILD_COLORS, required: true, type: String },
		description: { default: "", type: String },
		/** One of the fixed emblem keys. */
		emblem: { enum: GUILD_EMBLEMS, required: true, type: String },
		joinMode: { default: "request", enum: GUILD_JOIN_MODES, type: String },
		/**
		 * Guild level of `xp` (guilds-rules `guildLevel`), raised by the guild XP
		 * job (#245). Rows from before the field read as level 1.
		 */
		level: { default: 1, min: 1, type: Number },
		/**
		 * Members right now (owner included). Kept by `$inc` in the same
		 * transaction as the member row; the cap guard reads it
		 * (`memberCount: { $lt: GUILD_MEMBER_CAP }`).
		 */
		memberCount: { default: 0, min: 0, type: Number },
		/** Display name as typed (letters, digits, single spaces). */
		name: { required: true, type: String },
		/** Lower-case name: case-insensitive uniqueness. */
		nameKey: { required: true, type: String, unique: true },
		/**
		 * Look-alike key of the name (`guildLookKey` in
		 * @hype/contracts/guild-keys): unique, so two names that read the same
		 * cannot both exist. Rows from before the field get it from
		 * `guilds:backfill-keys` (apps/server).
		 */
		nameLookKey: { type: String },
		ownerId: { ref: "User", required: true, type: ObjectId },
		/** The level up to which the members were paid their level rewards. */
		paidLevel: { default: 1, min: 1, type: Number },
		/** The banner pattern the owner picked; unset: drawn from the id. */
		pattern: {
			enum: [...BANNER_PATTERNS, ...BANNER_PATTERNS_EARNED],
			type: String,
		},
		/** Sum of the members' play time in seconds (refreshed, see `statsAt`). */
		playtime: { default: 0, min: 0, type: Number },
		/** Sum of the members' total XP (Profile.score); the leaderboard order. */
		score: { default: 0, type: Number },
		/**
		 * Member cap (owner included). Starts at GUILD_BASE_SEATS; only a seat
		 * purchase (server side, a later piece) raises it, up to GUILD_MAX_SEATS.
		 * Rows from before this field read as the base through `guildSeats`.
		 */
		seats: {
			default: GUILD_BASE_SEATS,
			max: GUILD_MAX_SEATS,
			min: GUILD_BASE_SEATS,
			type: Number,
		},
		/**
		 * The season ranking (#1207), refreshed with `score`: the season the
		 * season fields are of, the members' XP of it (SeasonPlayer.xp), the
		 * guild's weekly scores of it, and the order of the season board
		 * (guilds-rules `seasonScoreOf`). Zeroed when a new season starts.
		 */
		seasonNumber: { default: 0, min: 0, type: Number },
		seasonPoints: { default: 0, min: 0, type: Number },
		seasonScore: { default: 0, min: 0, type: Number },
		seasonXp: { default: 0, min: 0, type: Number },
		/** When `score` / `playtime` were last summed. */
		statsAt: { type: Date },
		/** Upper-case tag (2 to 5 letters or digits), unique; also the page URL. */
		tag: { required: true, type: String, unique: true },
		/** Look-alike key of the tag ("T0P" and "TOP" share one); unique like `nameLookKey`. */
		tagLookKey: { type: String },
		/** Guild XP, all of it; the sum of the applied rows of `guild_xp`. */
		xp: { default: 0, min: 0, type: Number },
	},
	{ collection: "guilds", timestamps: true }
);
/**
 * Look-alike uniqueness. Partial (string keys only) so the index builds over
 * rows from before the fields; the backfill gives those rows their keys.
 */
guildSchema.index(
	{ nameLookKey: 1 },
	{
		partialFilterExpression: { nameLookKey: { $type: "string" } },
		unique: true,
	}
);
guildSchema.index(
	{ tagLookKey: 1 },
	{ partialFilterExpression: { tagLookKey: { $type: "string" } }, unique: true }
);
/** Leaderboard: GET /api/guilds sorts {score: -1, _id: 1}. */
guildSchema.index(keys(["score", -1], ["_id", 1]));
/** Season board: GET /api/guilds sorts {seasonScore: -1, _id: 1}. */
guildSchema.index(keys(["seasonScore", -1], ["_id", 1]));
/** Stats refresh job walks the oldest totals first. */
guildSchema.index(keys(["statsAt", 1], ["_id", 1]));

export const GuildModel = defineModel("Guild", guildSchema);
export type Guild = InferSchemaType<typeof guildSchema>;

/* -------------------------------------------------------------------------- */
/* GuildMember                                                               */
/* -------------------------------------------------------------------------- */
const guildMemberSchema = new Schema(
	{
		guildId: { ref: "Guild", required: true, type: ObjectId },
		joinedAt: { default: Date.now, type: Date },
		rank: { default: "member", enum: GUILD_RANKS, type: String },
		/** SteamID64 of the member (tag lookups by SteamID: leaderboards, game). */
		steamId: { default: "", type: String },
		/** Unique: a player is in at most one guild. */
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
		/** Guild XP this member added to this guild (#245). */
		xp: { default: 0, min: 0, type: Number },
		/** The daily cap: the UTC day ("2026-12-25") and the guild XP added in it. */
		xpDay: { type: String },
		xpToday: { default: 0, min: 0, type: Number },
	},
	{ collection: "guild_members", timestamps: true }
);
/** Member list of a guild page, oldest first. */
guildMemberSchema.index(keys(["guildId", 1], ["joinedAt", 1], ["_id", 1]));
/** Tags next to names by SteamID (`$in` lookups; not partial, so `$in` can use it). */
guildMemberSchema.index({ steamId: 1 });

export const GuildMemberModel = defineModel("GuildMember", guildMemberSchema);
export type GuildMember = InferSchemaType<typeof guildMemberSchema>;

/* -------------------------------------------------------------------------- */
/* GuildPending - invites and join requests                                  */
/* -------------------------------------------------------------------------- */
const guildPendingSchema = new Schema(
	{
		/** Officer or owner who sent the invite (invites only). */
		byId: { ref: "User", type: ObjectId },
		/** Removed by the TTL index after this time (an unanswered invite or request lapses). */
		expiresAt: { required: true, type: Date },
		guildId: { ref: "Guild", required: true, type: ObjectId },
		kind: { enum: GUILD_PENDING_KINDS, required: true, type: String },
		steamId: { default: "", type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "guild_pending", timestamps: true }
);
/** One open invite or request per (guild, player). */
guildPendingSchema.index(keys(["guildId", 1], ["userId", 1]), {
	unique: true,
});
/** "My invites / my requests" and the per-player request cap. */
guildPendingSchema.index(keys(["userId", 1], ["kind", 1], ["createdAt", -1]));
/** A guild's open invites / requests (manage view, per-guild invite cap). */
guildPendingSchema.index(keys(["guildId", 1], ["kind", 1], ["createdAt", -1]));
guildPendingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GuildPendingModel = defineModel(
	"GuildPending",
	guildPendingSchema
);
export type GuildPending = InferSchemaType<typeof guildPendingSchema>;

/* -------------------------------------------------------------------------- */
/* GuildInviteLog - invites and requests logged (rate limits, cooldowns)      */
/* -------------------------------------------------------------------------- */
const guildInviteLogSchema = new Schema(
	{
		/** Officer or owner who sent the invite ("sent" rows). */
		byId: { ref: "User", type: ObjectId },
		/** Removed by the TTL index after this time (end of the window or cooldown). */
		expiresAt: { required: true, type: Date },
		guildId: { ref: "Guild", required: true, type: ObjectId },
		/**
		 * sent: a new invite went out; declined: the player turned it down;
		 * requested: officers were notified of the player's join request.
		 */
		kind: {
			enum: ["sent", "declined", "requested"],
			required: true,
			type: String,
		},
		/** The invited player, or the one who asked to join. */
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "guild_invite_log", timestamps: true }
);
/** Per-inviter sliding window. */
guildInviteLogSchema.index(keys(["byId", 1], ["kind", 1], ["createdAt", -1]));
/** Per-guild sliding window. */
guildInviteLogSchema.index(
	keys(["guildId", 1], ["kind", 1], ["createdAt", -1])
);
/** Decline cooldown and request notification pause of a (guild, player). */
guildInviteLogSchema.index(keys(["guildId", 1], ["userId", 1], ["kind", 1]));
guildInviteLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GuildInviteLogModel = defineModel(
	"GuildInviteLog",
	guildInviteLogSchema
);
export type GuildInviteLog = InferSchemaType<typeof guildInviteLogSchema>;

/* -------------------------------------------------------------------------- */
/* GuildContractWeek - picked guild contracts of one week                     */
/* -------------------------------------------------------------------------- */
const guildContractPickSchema = new Schema(
	{
		contractId: { ref: "Contract", required: true, type: ObjectId },
		/** Contract name when picked (the contract may be renamed or removed later). */
		name: { default: "", type: String },
		pickedAt: { required: true, type: Date },
		/** Officer or owner who picked it. */
		pickedById: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

const guildContractResultSchema = new Schema(
	{
		cap: { required: true, type: Number },
		completed: { required: true, type: Boolean },
		contractId: { ref: "Contract", required: true, type: ObjectId },
		contributors: { required: true, type: Number },
		goal: { required: true, type: Number },
		medal: { enum: ["bronze", "silver", "gold"], type: String },
		minimum: { required: true, type: Number },
		progress: { required: true, type: Number },
		qualified: { required: true, type: Number },
		/** Best contributors, counted amounts, highest first. */
		top: {
			default: [],
			type: [
				new Schema(
					{
						amount: { required: true, type: Number },
						userId: { ref: "User", required: true, type: ObjectId },
					},
					{ _id: false }
				),
			],
		},
	},
	{ _id: false }
);

const guildContractWeekSchema = new Schema(
	{
		/** Set when the week ended and `results` were frozen. */
		closedAt: { type: Date },
		guildId: { ref: "Guild", required: true, type: ObjectId },
		/** Left after the week ended and before it closed: they still count. */
		left: {
			default: [],
			type: [
				new Schema(
					{
						joinedAt: { required: true, type: Date },
						userId: { ref: "User", required: true, type: ObjectId },
					},
					{ _id: false }
				),
			],
		},
		/** Members the goals are sized for (the count at the first pick). */
		members: { required: true, type: Number },
		picks: { default: [], type: [guildContractPickSchema] },
		/** One of `picks`, or unset. */
		pinnedContractId: { ref: "Contract", type: ObjectId },
		/** Final bars per pick, written once when the week closes. */
		results: { default: [], type: [guildContractResultSchema] },
		/** Monday 00:00 UTC (guilds-week `weekStart`). */
		weekStart: { required: true, type: Date },
	},
	{ collection: "guild_contract_weeks", timestamps: true }
);
/** One row per guild and week. */
guildContractWeekSchema.index(keys(["guildId", 1], ["weekStart", 1]), {
	unique: true,
});
/** The close job: open weeks that have ended. */
guildContractWeekSchema.index(keys(["closedAt", 1], ["weekStart", 1]));

export const GuildContractWeekModel = defineModel(
	"GuildContractWeek",
	guildContractWeekSchema
);
export type GuildContractWeek = InferSchemaType<typeof guildContractWeekSchema>;

// Each week's rival pairs and the Rival Cup.
export * from "./guild-rivals";
// The social side (log, invite links) lives in its own file.
export * from "./guild-social";
// Each closed week's score, place and best member.
export * from "./guild-week-scores";
// Guild XP and the level rewards paid from it.
export * from "./guild-xp";
