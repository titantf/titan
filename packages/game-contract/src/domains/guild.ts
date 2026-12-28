// Domain contract: a player's own guild in game (#1936), part of the
// players-chat domain (ARCHITECTURE.md §15.2), for `!guild`.
//
// `GET /players/:steamId64/guild`: the guild, its contracts of this week and
// the members who play on our servers now; without a guild, the player's open
// invites. Members with a private profile are left out of `playing`.
import { z } from "zod";

import { ObjectIdString } from "../common";
import { GameGuildInvite } from "./guild-invites";

/** One picked contract of this week. */
export const GameGuildContract = z.object({
	completed: z.boolean(),
	goal: z.number().int(),
	name: z.string(),
	/** The officers marked it as the one to work on. */
	pinned: z.boolean(),
	progress: z.number().int(),
	/** How often the player took it this week, at most `takesMax`. */
	taken: z.number().int(),
	/** How often a player may take one in a week (`GUILD_LIMIT`). */
	takesMax: z.number().int(),
});
export type GameGuildContract = z.infer<typeof GameGuildContract>;

/** A member who plays now, and where. */
export const GameGuildMate = z.object({
	full: z.boolean(),
	/** On the calling server. */
	here: z.boolean(),
	/** The server asks for a password. */
	locked: z.boolean(),
	map: z.string(),
	name: z.string(),
	players: z.number().int(),
	/** The server, for `sm_hop <id>`. */
	serverId: ObjectIdString,
	serverName: z.string(),
	slots: z.number().int(),
});
export type GameGuildMate = z.infer<typeof GameGuildMate>;

/** `GET /players/:steamId64/guild` */
export const GameGuildResponse = z.object({
	/** Pinned first, as on the guild page; empty without a guild. */
	contracts: z.array(GameGuildContract),
	guild: z.object({ name: z.string(), tag: z.string() }).nullable(),
	/** Open invites of a player without a guild; empty with one. */
	invites: z.array(GameGuildInvite),
	/** Members the player can join first, then by name; never the player. */
	playing: z.array(GameGuildMate),
});
export type GameGuildResponse = z.infer<typeof GameGuildResponse>;
