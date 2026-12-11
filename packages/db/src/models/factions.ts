// Work package: factions
//
// Player factions (clans): a named group with a short tag shown next to its
// members' names, up to FACTION_MEMBER_CAP members, ranks owner / officer /
// member. Rules and constants live in @hype/contracts/factions-limits.
// New collections only (legacy had an empty `factions` table):
//   factions          - one row per faction (name, tag, look, join mode, totals)
//   faction_members   - one row per member; `userId` is unique (one faction per player)
//   faction_pending   - open invites (faction -> player) and join requests (player -> faction)
import {
	FACTION_COLORS,
	FACTION_EMBLEMS,
	FACTION_JOIN_MODES,
	FACTION_PENDING_KINDS,
	FACTION_RANKS,
} from "@hype/contracts/factions-limits";
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Compound index spec with explicit key order (formatters alphabetise object literals). */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

/* -------------------------------------------------------------------------- */
/* Faction                                                                     */
/* -------------------------------------------------------------------------- */
const factionSchema = new Schema(
	{
		/** One of the fixed palette colours (hex). */
		color: { enum: FACTION_COLORS, required: true, type: String },
		description: { default: "", type: String },
		/** One of the fixed emblem keys. */
		emblem: { enum: FACTION_EMBLEMS, required: true, type: String },
		joinMode: { default: "request", enum: FACTION_JOIN_MODES, type: String },
		/**
		 * Members right now (owner included). Kept by `$inc` in the same
		 * transaction as the member row; the cap guard reads it
		 * (`memberCount: { $lt: FACTION_MEMBER_CAP }`).
		 */
		memberCount: { default: 0, min: 0, type: Number },
		/** Display name as typed (letters, digits, single spaces). */
		name: { required: true, type: String },
		/** Lower-case name: case-insensitive uniqueness. */
		nameKey: { required: true, type: String, unique: true },
		ownerId: { ref: "User", required: true, type: ObjectId },
		/** Sum of the members' play time in seconds (refreshed, see `statsAt`). */
		playtime: { default: 0, min: 0, type: Number },
		/** Sum of the members' total XP (Profile.score); the leaderboard order. */
		score: { default: 0, type: Number },
		/** When `score` / `playtime` were last summed. */
		statsAt: { type: Date },
		/** Upper-case tag (2 to 5 letters or digits), unique; also the page URL. */
		tag: { required: true, type: String, unique: true },
	},
	{ collection: "factions", timestamps: true }
);
/** Leaderboard: GET /api/factions sorts {score: -1, _id: 1}. */
factionSchema.index(keys(["score", -1], ["_id", 1]));
/** Stats refresh job walks the oldest totals first. */
factionSchema.index(keys(["statsAt", 1], ["_id", 1]));

export const FactionModel = defineModel("Faction", factionSchema);
export type Faction = InferSchemaType<typeof factionSchema>;

/* -------------------------------------------------------------------------- */
/* FactionMember                                                               */
/* -------------------------------------------------------------------------- */
const factionMemberSchema = new Schema(
	{
		factionId: { ref: "Faction", required: true, type: ObjectId },
		joinedAt: { default: Date.now, type: Date },
		rank: { default: "member", enum: FACTION_RANKS, type: String },
		/** SteamID64 of the member (tag lookups by SteamID: leaderboards, game). */
		steamId: { default: "", type: String },
		/** Unique: a player is in at most one faction. */
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "faction_members", timestamps: true }
);
/** Member list of a faction page, oldest first. */
factionMemberSchema.index(keys(["factionId", 1], ["joinedAt", 1], ["_id", 1]));
/** Tags next to names by SteamID (`$in` lookups; not partial, so `$in` can use it). */
factionMemberSchema.index({ steamId: 1 });

export const FactionMemberModel = defineModel(
	"FactionMember",
	factionMemberSchema
);
export type FactionMember = InferSchemaType<typeof factionMemberSchema>;

/* -------------------------------------------------------------------------- */
/* FactionPending - invites and join requests                                  */
/* -------------------------------------------------------------------------- */
const factionPendingSchema = new Schema(
	{
		/** Officer or owner who sent the invite (invites only). */
		byId: { ref: "User", type: ObjectId },
		/** Removed by the TTL index after this time (an unanswered invite or request lapses). */
		expiresAt: { required: true, type: Date },
		factionId: { ref: "Faction", required: true, type: ObjectId },
		kind: { enum: FACTION_PENDING_KINDS, required: true, type: String },
		steamId: { default: "", type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "faction_pending", timestamps: true }
);
/** One open invite or request per (faction, player). */
factionPendingSchema.index(keys(["factionId", 1], ["userId", 1]), {
	unique: true,
});
/** "My invites / my requests" and the per-player request cap. */
factionPendingSchema.index(keys(["userId", 1], ["kind", 1], ["createdAt", -1]));
/** A faction's open invites / requests (manage view, per-faction invite cap). */
factionPendingSchema.index(
	keys(["factionId", 1], ["kind", 1], ["createdAt", -1])
);
factionPendingSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const FactionPendingModel = defineModel(
	"FactionPending",
	factionPendingSchema
);
export type FactionPending = InferSchemaType<typeof factionPendingSchema>;
