// The Discord bot's game routes, under /api/discord/bot (routes/discord.ts,
// which checks the bot's token first).
//
//   GET /bot/season    the current season, its top players, the asker's standing
//   GET /bot/servers   the game servers that are up
//   GET /bot/profile   a player's profile by name, or behind a Discord account
//   GET /bot/contracts the asker's running contracts, quests and packs
//   GET /bot/challenge this week's community challenge and the asker's part
//   GET /bot/inventory the asker's item count, value and most valuable items
//   GET /bot/wallet    the asker's balances
import { Hono } from "hono";
import { z } from "zod";

import { badRequest } from "../lib/errors";
import { type AppEnv, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { challengeView } from "../services/discord-bot/challenge";
import { contractsView } from "../services/discord-bot/contracts";
import {
	profileLookupSchema,
	seasonViewSchema,
	serversViewSchema,
} from "../services/discord-bot/game-schemas";
import { inventoryView, walletView } from "../services/discord-bot/holdings";
import {
	inventoryViewSchema,
	walletViewSchema,
} from "../services/discord-bot/holdings-schemas";
import { profileLookup } from "../services/discord-bot/profile";
import {
	challengeViewSchema,
	contractsViewSchema,
} from "../services/discord-bot/progress-schemas";
import {
	DISCORD_USER_HEADER,
	discordUserHeaderSchema,
} from "../services/discord-bot/schemas";
import { seasonView } from "../services/discord-bot/season";
import { serversView } from "../services/discord-bot/servers";

/** The asker is optional: without one the answer has the public part only. */
const askerHeader = discordUserHeaderSchema.partial();

const profileQuery = z.object({
	q: z.string().trim().min(1).max(64).optional(),
	self: z.enum(["true", "false"]).default("false"),
});

export const discordGameRoutes = (authNote: string, idNote: string) =>
	new Hono<AppEnv>()
		.get(
			"/season",
			describe({
				description: `${authNote} ${idNote} The current season, its top 5 players and, when the header names a linked Discord account, that player's own standing and next rewards. you.private true means the profile is private: the bot answers the asker only.`,
				response: seasonViewSchema,
				summary: "The current season for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", askerHeader),
			async (c) =>
				c.json(await seasonView(c.req.valid("header")[DISCORD_USER_HEADER]))
		)
		.get(
			"/servers",
			describe({
				description: `${authNote} Listed game servers that are up, fullest first, at most 25. Join links are GET /api/servers/{id}/connect.`,
				response: serversViewSchema,
				summary: "Live game servers for the Discord bot",
				tags: ["discord"],
			}),
			async (c) => c.json(await serversView())
		)
		.get(
			"/profile",
			describe({
				description: `${authNote} ${idNote} A player's profile: the rank card of GET /api/discord/bot/players with playtime, guild, badges and the XP to the next level. With q the player is looked up by profile handle, SteamID or exact Steam name; without it the player is the one linked to the Discord account in the header, with the same self rule as GET /api/discord/bot/link. Everything the asker may not see answers status "not_found".`,
				response: profileLookupSchema,
				summary: "A player's profile for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", askerHeader),
			validate("query", profileQuery),
			async (c) => {
				const discordId = c.req.valid("header")[DISCORD_USER_HEADER];
				const { q, self } = c.req.valid("query");
				if (q) {
					return c.json(await profileLookup({ query: q }));
				}
				if (!discordId) {
					throw badRequest("Name a player with q or the Discord header");
				}
				return c.json(
					await profileLookup({ discordId, self: self === "true" })
				);
			}
		)
		.get(
			"/contracts",
			describe({
				description: `${authNote} ${idNote} The running daily, market and campaign contracts of the player linked to the Discord account in the header (the contracts hub of GET /api/progression/hub), at most 10 with progress and time limit, and the daily contract and side contract slots. status "not_linked": no linked account. private true means the profile is private: the bot answers the asker only.`,
				response: contractsViewSchema,
				summary: "The asker's contracts for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", discordUserHeaderSchema),
			async (c) =>
				c.json(await contractsView(c.req.valid("header")[DISCORD_USER_HEADER]))
		)
		.get(
			"/challenge",
			describe({
				description: `${authNote} ${idNote} This week's community goal (GET /api/challenges/community): progress, players, the top 5 contributors and, when the header names a linked Discord account, that player's points and place. week null: no goal runs.`,
				response: challengeViewSchema,
				summary: "The community goal for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", askerHeader),
			async (c) =>
				c.json(await challengeView(c.req.valid("header")[DISCORD_USER_HEADER]))
		)
		.get(
			"/inventory",
			describe({
				description: `${authNote} ${idNote} The inventory of the player linked to the Discord account in the header: items in all, held copies, shop value in cents and the 5 most valuable items. Owner only: the bot shows it to the asker alone, whatever the inventory privacy. status "not_linked": no linked account.`,
				response: inventoryViewSchema,
				summary: "The asker's inventory for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", discordUserHeaderSchema),
			async (c) =>
				c.json(await inventoryView(c.req.valid("header")[DISCORD_USER_HEADER]))
		)
		.get(
			"/wallet",
			describe({
				description: `${authNote} ${idNote} The balances of the player linked to the Discord account in the header (GET /api/commerce/wallets without the history): credits in cents, gems, lucky coins and tokens, each with its change of the last 24 hours. Owner only: the bot shows it to the asker alone. status "not_linked": no linked account.`,
				response: walletViewSchema,
				summary: "The asker's wallet for the Discord bot",
				tags: ["discord"],
			}),
			validate("header", discordUserHeaderSchema),
			async (c) =>
				c.json(await walletView(c.req.valid("header")[DISCORD_USER_HEADER]))
		);
