// The prize pool of a guild (#6339): members put items in, and the only way
// out is a guild-only giveaway an Officer or the Guildmaster starts. Read and
// written under /api/casino/guild-pool, for the viewer's own guild.
import { z } from "zod";

import { casinoItemSchema } from "./casino";

export const GUILD_POOL = {
	/** Items a member adds at once: each one is named in the guild log. */
	maxAdd: 50,
	/** Items that lie in the pool at once. */
	maxItems: 1000,
	/**
	 * A giveaway from the pool runs at least an hour and takes any number of
	 * entries, so whoever starts it cannot choose who is in time for it.
	 */
	minLengthSec: 3600,
} as const;

/** An item in the pool. `id` is what a giveaway from the pool takes. */
export const guildPoolItemSchema = casinoItemSchema.extend({
	addedAt: z.string(),
	/** Who put it in; null when their account is gone. */
	giver: z
		.object({
			avatar: z.string(),
			id: z.string(),
			name: z.string(),
			nameColor: z.string(),
			steamId: z.string(),
		})
		.nullable(),
});
export type GuildPoolItem = z.infer<typeof guildPoolItemSchema>;

export const guildPoolSchema = z.object({
	/** The viewer may start a giveaway from it (Officer, Guildmaster). */
	canGive: z.boolean(),
	/** Newest first. */
	items: z.array(guildPoolItemSchema),
});
export type GuildPool = z.infer<typeof guildPoolSchema>;

/** What an add leaves: how many items went in and how many are there now. */
export const guildPoolAddedSchema = z.object({
	added: z.number().int(),
	total: z.number().int(),
});
export type GuildPoolAdded = z.infer<typeof guildPoolAddedSchema>;
