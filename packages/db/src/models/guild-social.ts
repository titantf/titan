// Work package: guilds (the social side, issue #688)
//
//   guild_events       - the guild log: one row per thing that happened
//                        (joined, left, kicked, ranks, contracts, rare
//                        drops), written in the same transaction as the
//                        change itself
//   guild_invite_links - shareable invite links (officers, owner): an end
//                        date, an optional use limit, cancelled by deleting
//
// Every row goes when its guild is disbanded (services/guilds/ranks.ts).
import {
	GUILD_DROP_HOWS,
	GUILD_EVENT_KINDS,
	GUILD_JOIN_VIA,
} from "@hype/contracts/guild-social";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** Compound index spec with explicit key order (formatters alphabetise object literals). */
const keys = (...pairs: [string, 1 | -1][]): Record<string, 1 | -1> =>
	Object.fromEntries(pairs);

/* -------------------------------------------------------------------------- */
/* GuildEvent - the guild log                                                 */
/* -------------------------------------------------------------------------- */
const guildEventSchema = new Schema(
	{
		/** Who did it, when someone else than the player (kick, rank, invite, link). */
		byId: { ref: "User", type: ObjectId },
		/** Contract name at the time (picked, contract_done). */
		contract: { type: String },
		/** The guild-only giveaway (giveaway, giveaway_won), as it was then. */
		giveaway: {
			type: new Schema(
				{
					/** Its items are from the prize pool (#6339). */
					fromPool: { type: Boolean },
					number: { required: true, type: Number },
					title: { required: true, type: String },
				},
				{ _id: false }
			),
		},
		guildId: { ref: "Guild", required: true, type: ObjectId },
		/** How the member got the item (drop). */
		how: { enum: GUILD_DROP_HOWS, type: String },
		/** The rare item (drop). */
		itemId: { ref: "StoreItem", type: ObjectId },
		/** Names of the items put in the prize pool (pool_added), one per copy. */
		items: { default: undefined, type: [String] },
		kind: { enum: GUILD_EVENT_KINDS, required: true, type: String },
		/** The guild level reached (level). */
		level: { type: Number },
		medal: { enum: ["bronze", "silver", "gold"], type: String },
		/** Serial of the copy, when the drop was one copy (drop). */
		serial: { type: Number },
		/** The player the line is about. */
		userId: { ref: "User", type: ObjectId },
		/** How a player joined (joined rows). */
		via: { enum: GUILD_JOIN_VIA, type: String },
	},
	{ collection: "guild_events", timestamps: { updatedAt: false } }
);
/** The log of a guild, newest first (cursor on _id). */
guildEventSchema.index(keys(["guildId", 1], ["_id", -1]));
/** Whose join is in the log: asked on every first page of it (#1459). */
guildEventSchema.index(keys(["guildId", 1], ["kind", 1], ["userId", 1]));

export const GuildEventModel = defineModel("GuildEvent", guildEventSchema);
export type GuildEventRow = InferSchemaType<typeof guildEventSchema>;

/* -------------------------------------------------------------------------- */
/* GuildInviteLink                                                            */
/* -------------------------------------------------------------------------- */
const guildInviteLinkSchema = new Schema(
	{
		/** Officer or owner who made it. */
		byId: { ref: "User", required: true, type: ObjectId },
		/** The /guilds/invite/<code> part: random, unique. */
		code: { required: true, type: String, unique: true },
		/** The link stops working then; the TTL index removes it. */
		expiresAt: { required: true, type: Date },
		guildId: { ref: "Guild", required: true, type: ObjectId },
		/** Unset: no use limit (the seats still cap it). */
		maxUses: { min: 1, type: Number },
		/** Players who joined through it. */
		uses: { default: 0, min: 0, type: Number },
	},
	{ collection: "guild_invite_links", timestamps: true }
);
/** A guild's open links (officer list, per-guild cap). */
guildInviteLinkSchema.index(keys(["guildId", 1], ["createdAt", -1]));
guildInviteLinkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const GuildInviteLinkModel = defineModel(
	"GuildInviteLink",
	guildInviteLinkSchema
);
export type GuildInviteLink = InferSchemaType<typeof guildInviteLinkSchema>;
