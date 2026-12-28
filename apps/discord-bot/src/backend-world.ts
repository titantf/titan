// The world part of the bot's backend API (/api/discord/bot/guild, /item,
// /events, /inventory and /wallet): the shapes /guild, /item, /market,
// /events, /inventory and /wallet show, and the calls for them
// (backend-game.ts adds them to the game backend).
import { z } from "zod";

import type { Call } from "./backend-game";

/* ---------------------------------- guild --------------------------------- */

const guildSchema = z.discriminatedUnion("status", [
	z.object({
		guild: z.object({
			createdAt: z.string(),
			description: z.string(),
			/** The emblem on the guild's colour, as an SVG picture. Null: not known; absent from an older server. */
			emblemSvg: z.string().nullish(),
			joinMode: z.string(),
			memberCap: z.number(),
			memberCount: z.number(),
			name: z.string(),
			owner: z.string().nullable(),
			playtimeHours: z.number(),
			/** Place on the guild leaderboard. Null: not placed. */
			position: z.number().nullable(),
			score: z.number(),
			tag: z.string(),
		}),
		/** Last week's guild contracts. Null: the guild took no part. */
		lastWeek: z
			.object({
				of: z.number(),
				place: z.number().nullable(),
				score: z.number(),
			})
			.nullable(),
		/** What each stored rank is called on the website (#1298); absent from an older server. */
		rankLabels: z.record(z.string(), z.string()).optional(),
		status: z.literal("ok"),
		top: z
			.array(
				z.object({
					level: z.number(),
					name: z.string(),
					rank: z.string(),
					/** Rebirths so far; no name shows them (#1916). */
					rebirths: z.number().optional(),
					xp: z.number(),
				})
			)
			.max(5),
	}),
	z.object({ status: z.literal("not_found") }),
]);
export type GuildView = z.infer<typeof guildSchema>;

const guildInviteSchema = z.discriminatedUnion("status", [
	z.object({ name: z.string(), status: z.literal("joined"), tag: z.string() }),
	/** The website's rules said no; message is its reason. */
	z.object({ message: z.string(), status: z.literal("refused") }),
	z.object({
		status: z.enum(["banned", "no_invite", "not_found", "not_linked"]),
	}),
]);
export type GuildInviteAnswer = z.infer<typeof guildInviteSchema>;

const inviteDmAnswerSchema = z.object({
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

/* ---------------------------------- item ---------------------------------- */

/** Money in cents; null: none. */
const cents = z.number().nullable();

const itemSchema = z.discriminatedUnion("status", [
	z.object({
		/** Other names that matched. */
		also: z.array(z.string()).max(5),
		item: z.object({
			description: z.string(),
			id: z.string(),
			image: z.string().nullable(),
			name: z.string(),
			quality: z.string(),
			/** Null: not for sale in the shop. */
			shopPrice: cents,
			type: z.string(),
		}),
		market: z.object({
			change7dPct: z.number().nullable(),
			listings: z.number(),
			lowestListing: cents,
			median7d: cents,
			median24h: cents,
			orderCount: z.number(),
			ordersWanted: z.number(),
			topOrder: cents,
			volume7d: z.number(),
			volume24h: z.number(),
		}),
		status: z.literal("ok"),
	}),
	z.object({ status: z.literal("not_found") }),
]);
export type ItemLookup = z.infer<typeof itemSchema>;

/* --------------------------------- events --------------------------------- */

const eventsSchema = z.object({
	events: z
		.array(
			z.object({
				allDay: z.boolean(),
				endAt: z.string().nullable(),
				going: z.number(),
				id: z.string(),
				live: z.boolean(),
				startAt: z.string(),
				title: z.string(),
			})
		)
		.max(8),
});
export type EventsView = z.infer<typeof eventsSchema>;

/* -------------------------------- holdings -------------------------------- */

const inventorySchema = z.discriminatedUnion("status", [
	z.object({
		/** Copies a game, giveaway, lottery or mystery box holds. */
		held: z.number(),
		status: z.literal("ok"),
		steamId: z.string(),
		/** The most valuable items, a line per kind. */
		top: z
			.array(
				z.object({
					count: z.number(),
					/** Level and Unusual effect, when it is one copy (#1621). */
					detail: z.string().nullish(),
					image: z.string().nullable(),
					name: z.string(),
					price: z.number(),
					quality: z.string(),
				})
			)
			.max(5),
		total: z.number(),
		valueCents: z.number(),
	}),
	z.object({ status: z.literal("not_linked") }),
]);
export type InventoryView = z.infer<typeof inventorySchema>;

/** Daily tokens are retired (#1000), so the API no longer sends them. */
export const WALLET_CURRENCIES = [
	"credits",
	"gems",
	"luckycoins",
	"tickets",
] as const;

const walletSchema = z.discriminatedUnion("status", [
	z.object({
		status: z.literal("ok"),
		wallets: z.array(
			z.object({
				/** Credits in cents, the rest in whole units. */
				balance: z.number(),
				change24h: z.number(),
				currency: z.enum(WALLET_CURRENCIES),
			})
		),
	}),
	z.object({ status: z.literal("not_linked") }),
]);
export type WalletView = z.infer<typeof walletSchema>;

/* ---------------------------------- calls --------------------------------- */

export interface WorldBackend {
	/** The asker takes the invite of the guild with this tag. */
	acceptGuildInvite: (
		discordId: string,
		tag: string
	) => Promise<GuildInviteAnswer>;
	/** The asker accepts or declines the invite of a DM (its buttons). */
	answerGuildInvite: (
		discordId: string,
		inviteId: string,
		accept: boolean
	) => Promise<InviteDmAnswer>;
	/** Upcoming and live events. */
	events: () => Promise<EventsView>;
	/** A guild by tag. */
	guild: (tag: string) => Promise<GuildView>;
	/** The asker's own items. */
	inventory: (discordId: string) => Promise<InventoryView>;
	/** An item by name or id, with its market. */
	item: (query: string) => Promise<ItemLookup>;
	/** The asker's own balances. */
	wallet: (discordId: string) => Promise<WalletView>;
}

export const worldBackend = (call: Call): WorldBackend => ({
	acceptGuildInvite: (discordId, tag) =>
		call("POST", "/guild/accept", guildInviteSchema, {
			body: { tag },
			discordId,
		}),
	answerGuildInvite: (discordId, inviteId, accept) =>
		call("POST", `/guild/invites/${inviteId}/answer`, inviteDmAnswerSchema, {
			body: { accept },
			discordId,
		}),
	events: () => call("GET", "/events", eventsSchema),
	guild: (tag) =>
		call("GET", `/guild?tag=${encodeURIComponent(tag)}`, guildSchema),
	inventory: (discordId) =>
		call("GET", "/inventory", inventorySchema, { discordId }),
	item: (query) =>
		call("GET", `/item?q=${encodeURIComponent(query)}`, itemSchema),
	wallet: (discordId) => call("GET", "/wallet", walletSchema, { discordId }),
});
