// Wire shapes of the Discord bot API (/api/discord/bot/*, routes/discord.ts).
// Each shape is defined here once: the route documents its answer with the
// schema and the data layer (data.ts) is typed from it.
import { z } from "zod";

export const BOARDS = ["overall", "dodgeball", "countries"] as const;
export type Board = (typeof BOARDS)[number];

/** A Discord user id (snowflake). */
export const DISCORD_ID_RE = /^\d{15,22}$/u;

/**
 * The Discord account a link call is about. It travels in this request header
 * and never in the path: the request log records the path of every call
 * (lib/logging.ts) and must not name who ran a command. Lower case, as the
 * header validator sees it.
 */
export const DISCORD_USER_HEADER = "x-discord-user-id";

export const discordUserHeaderSchema = z.object({
	[DISCORD_USER_HEADER]: z.string().regex(DISCORD_ID_RE, "Invalid Discord id"),
});

export const leaderboardRowSchema = z.object({
	countryCode: z.string().nullable(),
	kdr: z.number().optional(),
	level: z.number().optional(),
	name: z.string(),
	players: z.number().optional(),
	rank: z.number(),
	score: z.number().optional(),
	skillRating: z.number().optional(),
	topSpeed: z.number().optional(),
});
export type LeaderboardRow = z.infer<typeof leaderboardRowSchema>;

export const leaderboardResponseSchema = z.object({
	board: z.enum(BOARDS),
	rows: z.array(leaderboardRowSchema),
});

export const playerCardSchema = z.object({
	avatar: z.string().nullable(),
	country: z.object({ code: z.string(), name: z.string() }).nullable(),
	deaths: z.number(),
	kdr: z.number(),
	kills: z.number(),
	level: z.number(),
	name: z.string(),
	private: z.boolean(),
	rank: z.object({
		country: z.number().nullable(),
		overall: z.number(),
		total: z.number(),
	}),
	score: z.number(),
	steamId: z.string(),
});
export type PlayerCard = z.infer<typeof playerCardSchema>;

/**
 * A lookup has two answers only. "not_found" also stands for everything the
 * asker may not see (a private profile, a link whose owner keeps sharing
 * off), so an answer never tells those apart from a player who does not exist.
 */
export const playerLookupSchema = z.discriminatedUnion("status", [
	z.object({ player: playerCardSchema, status: z.literal("ok") }),
	z.object({ player: z.null(), status: z.literal("not_found") }),
]);
export type PlayerLookup = z.infer<typeof playerLookupSchema>;

/** Whether a Discord account is linked, and whether its owner shares the rank. */
export const linkSharingSchema = z.object({
	linked: z.boolean(),
	shared: z.boolean(),
});
export type LinkSharing = z.infer<typeof linkSharingSchema>;

/** PUT body: the explicit target state, so a retry can never flip it back. */
export const setSharingSchema = z.object({ shared: z.boolean() });

export const removedSchema = z.object({ removed: z.boolean() });
