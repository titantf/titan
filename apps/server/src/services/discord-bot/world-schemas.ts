// What the Discord bot's world routes answer (routes/discord-world.ts): a
// guild, an item with its market, and the events. Public data only, apart from
// the answer to an accepted guild invite.
import { z } from "zod";

const iso = z.string();

/* ---------------------------------- guild --------------------------------- */

export const guildViewSchema = z.discriminatedUnion("status", [
	z.object({
		guild: z.object({
			createdAt: iso,
			description: z.string(),
			/** The emblem on the guild's colour, as an SVG picture; null for an emblem we do not know. */
			emblemSvg: z.string().nullable(),
			joinMode: z.string(),
			memberCap: z.number().int(),
			memberCount: z.number().int(),
			name: z.string(),
			owner: z.string().nullable(),
			playtimeHours: z.number(),
			/** Place on this season's guild board; null when not placed. */
			position: z.number().int().nullable(),
			score: z.number(),
			tag: z.string(),
		}),
		/** Last week's guild contracts score; null when the guild had none. */
		lastWeek: z
			.object({
				of: z.number().int(),
				place: z.number().int().nullable(),
				score: z.number(),
			})
			.nullable(),
		/** What each stored rank is called (GUILD_RANK_LABELS, #1298): owner is Guildmaster. */
		rankLabels: z.record(z.string(), z.string()),
		/** The members with the most XP, at most 5. */
		top: z
			.array(
				z.object({
					level: z.number().int(),
					name: z.string(),
					rank: z.string(),
					/** Rebirths so far; no name shows them (#1916). Absent without one. */
					rebirths: z.number().optional(),
					xp: z.number(),
				})
			)
			.max(5),
		status: z.literal("ok"),
	}),
	z.object({ status: z.literal("not_found") }),
]);
export type GuildView = z.infer<typeof guildViewSchema>;

/** What became of an invite the asker accepted. */
export const guildInviteAnswerSchema = z.discriminatedUnion("status", [
	z.object({ name: z.string(), status: z.literal("joined"), tag: z.string() }),
	/** The website's rules said no (full, already in a guild): its message. */
	z.object({ message: z.string(), status: z.literal("refused") }),
	z.object({
		status: z.enum(["banned", "no_invite", "not_found", "not_linked"]),
	}),
]);
export type GuildInviteAnswer = z.infer<typeof guildInviteAnswerSchema>;

/** What became of an invite answered with the buttons of its DM. */
export const inviteDmAnswerSchema = z.object({
	/** One sentence for the player. */
	message: z.string(),
	status: z.enum([
		"banned",
		"declined",
		"gone",
		"joined",
		"not_linked",
		"refused",
		"requested",
	]),
});
export type InviteDmAnswer = z.infer<typeof inviteDmAnswerSchema>;

/* ------------------------------ item, market ------------------------------ */

/** A price in cents of credits; null: no data yet. */
const cents = z.number().nullable();

export const itemLookupSchema = z.discriminatedUnion("status", [
	z.object({
		/** Other items whose names matched, at most 5. */
		also: z.array(z.string()).max(5),
		item: z.object({
			description: z.string(),
			id: z.string(),
			image: z.string().nullable(),
			name: z.string(),
			quality: z.string(),
			/** Price in the shop; null: not sold there. */
			shopPrice: cents,
			type: z.string(),
		}),
		market: z.object({
			change7dPct: z.number().nullable(),
			/** Active listings for credits. */
			listings: z.number().int(),
			lowestListing: cents,
			median7d: cents,
			median24h: cents,
			orderCount: z.number().int(),
			ordersWanted: z.number().int(),
			topOrder: cents,
			volume7d: z.number().int(),
			volume24h: z.number().int(),
		}),
		status: z.literal("ok"),
	}),
	z.object({ status: z.literal("not_found") }),
]);
export type ItemLookup = z.infer<typeof itemLookupSchema>;

/* --------------------------------- events --------------------------------- */

export const eventsViewSchema = z.object({
	events: z
		.array(
			z.object({
				allDay: z.boolean(),
				endAt: iso.nullable(),
				/** Players who said they go. */
				going: z.number().int(),
				id: z.string(),
				live: z.boolean(),
				startAt: iso,
				title: z.string(),
			})
		)
		.max(8),
});
export type EventsView = z.infer<typeof eventsViewSchema>;
