// Work package: discord
//
// Backend API of the Discord bot (apps/discord-bot). The bot is its own
// service with no database access: it answers Discord's slash commands and
// reads everything it shows from here. Server-to-server only:
// `Authorization: Bearer <token>`, the server stores only the token's sha256
// (DISCORD_BOT_API_TOKEN_SHA256). Unset = every route answers 401, the bot is off.
//
//   GET    /bot/leaderboards/:board   overall | dodgeball | countries, top 10
//   GET    /bot/players?q=            a player's rank card by name, SteamID or handle
//   GET    /bot/link                  the player linked to a Discord account (?self=true for the owner)
//   DELETE /bot/link                  remove that link (the bot only sends the caller's own id)
//   GET    /bot/link/sharing          whether the owner lets other members see the rank
//   PUT    /bot/link/sharing          turn that on or off (the bot only sends the caller's own id)
//   GET    /bot/season and more       what the game commands show (./discord-game.ts)
//   POST   /bot/tickets, /bot/relays/*  tickets from Discord and the staff replies to them
//                                     (./discord-tickets.ts)
//   POST   /bot/roles/*, /bot/activity  roles and activity credits in the community
//                                     server, both off by default (./discord-community.ts)
//   POST   /bot/chat/*                global chat to and from the Discord channel
//                                     (./discord-chat.ts)
//
// The link routes take the Discord id in the X-Discord-User-Id header, never
// in the path: the request log records every path, and it must not name who
// ran a command. Nothing here adds the id to the log either.
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import { bannedError } from "../lib/ban-gate";
import { unauthorized } from "../lib/errors";
import { type AppEnv, rateLimit, validate } from "../lib/http";
import { logEvent } from "../lib/request-log";
import { describe, documentAuth } from "../lib/route-meta";
import {
	findPlayer,
	leaderboardRows,
	linkedPlayer,
	linkHeldByBan,
	linkSharing,
	removeLink,
	setLinkSharing,
} from "../services/discord-bot/data";
import { checkRolesSoon } from "../services/discord-bot/role-sync";
import {
	BOARDS,
	DISCORD_USER_HEADER,
	discordUserHeaderSchema,
	leaderboardResponseSchema,
	linkSharingSchema,
	playerLookupSchema,
	removedSchema,
	setSharingSchema,
} from "../services/discord-bot/schemas";
import {
	botTokenWarning,
	parseBotTokenHashes,
} from "../services/discord-bot/token";
import { tokenMatches } from "../services/tradebot/signing";
import { discordChatRoutes } from "./discord-chat";
import {
	discordCommunityRoutes,
	reportDiscordCommunityConfig,
	rolesEnabled,
} from "./discord-community";
import { discordGameRoutes } from "./discord-game";
import { discordTicketRoutes } from "./discord-tickets";
import { discordWorldRoutes } from "./discord-world";

/** Accepted token hashes ("new,old" during a rotation). Empty = bot API off. */
const botTokens = parseBotTokenHashes(ENV.DISCORD_BOT_API_TOKEN_SHA256);

/** Boot warning when a configured hash was dropped (app.ts, once the logger is up). */
export function reportDiscordBotConfig(): void {
	const warning = botTokenWarning(botTokens);
	if (warning) {
		logEvent("warn", { ...warning });
	}
	reportDiscordCommunityConfig();
}

const AUTH_NOTE =
	"Server-to-server (the Discord bot service): `Authorization: Bearer <token>` whose sha256 is in DISCORD_BOT_API_TOKEN_SHA256.";
const ID_NOTE =
	"The Discord account is named by the X-Discord-User-Id header, so it never appears in a URL or a request log.";

/* ---------------------------------- routes --------------------------------- */

const bot = new Hono<AppEnv>();

bot.use(
	"*",
	documentAuth({ role: "discord-bot", schemes: ["bearer"] }),
	// Before the token check, so guesses are limited too. In memory: only the
	// bot calls this, and a database write per slash command would be waste.
	rateLimit({
		by: "ip",
		key: "discord.bot",
		max: 600,
		store: "memory",
		windowMs: 60_000,
	}),
	async (c, next) => {
		const header = c.req.header("authorization") ?? "";
		const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
		// Every hash is compared (no early exit) so timing does not reveal which one matched.
		const matches = botTokens.hashes.map((h) => tokenMatches(token, h));
		if (!(token && matches.includes(true))) {
			throw unauthorized("Invalid bot token");
		}
		await next();
	}
);

bot.get(
	"/leaderboards/:board",
	describe({
		description: `${AUTH_NOTE} Top 10 rows of one leaderboard, from the website's leaderboard cache.`,
		response: leaderboardResponseSchema,
		summary: "Leaderboard rows for the Discord bot",
		tags: ["discord"],
	}),
	validate("param", z.object({ board: z.enum(BOARDS) })),
	async (c) => {
		const { board } = c.req.valid("param");
		return c.json({ board, rows: await leaderboardRows(board) });
	}
);

bot.get(
	"/players",
	describe({
		description: `${AUTH_NOTE} Looks a player up by profile handle, SteamID or exact Steam name. A private profile answers status "not_found", like a player who does not exist.`,
		response: playerLookupSchema,
		summary: "A player's rank card for the Discord bot",
		tags: ["discord"],
	}),
	validate("query", z.object({ q: z.string().trim().min(1).max(64) })),
	async (c) => c.json(await findPlayer(c.req.valid("query").q))
);

bot.get(
	"/link",
	describe({
		description: `${AUTH_NOTE} ${ID_NOTE} The player whose website account is linked to this Discord account. With self=true (the Discord user asks about their own account) the player is always returned. Without it the player is returned only when the owner turned sharing on and the profile is not private; no link, sharing off and a private profile all answer status "not_found".`,
		response: playerLookupSchema,
		summary: "The player linked to a Discord account",
		tags: ["discord"],
	}),
	validate("header", discordUserHeaderSchema),
	validate(
		"query",
		z.object({ self: z.enum(["true", "false"]).default("false") })
	),
	async (c) =>
		c.json(
			await linkedPlayer(
				c.req.valid("header")[DISCORD_USER_HEADER],
				c.req.valid("query").self === "true"
			)
		)
);

bot.delete(
	"/link",
	describe({
		description: `${AUTH_NOTE} ${ID_NOTE} Removes the link between this Discord account and its website account (same effect as Settings > Connections > Disconnect), and the sharing setting with it. The bot calls it only with the id of the Discord user who ran /unlink.`,
		response: removedSchema,
		summary: "Remove a Discord to Steam link",
		tags: ["discord"],
	}),
	validate("header", discordUserHeaderSchema),
	async (c) => {
		const discordId = c.req.valid("header")[DISCORD_USER_HEADER];
		// The same answer as Disconnect on the website: a ban keeps the link,
		// so it also reaches this Discord account.
		if (await linkHeldByBan(discordId)) {
			throw bannedError();
		}
		const removed = await removeLink(discordId);
		if (rolesEnabled) {
			await checkRolesSoon(discordId);
		}
		// What happened, never to whom.
		c.get("log")?.set({ discord: { unlink: { removed } } });
		return c.json({ removed });
	}
);

bot.get(
	"/link/sharing",
	describe({
		description: `${AUTH_NOTE} ${ID_NOTE} Whether this Discord account is linked and whether its owner lets other Discord members see the linked player (off until the owner turns it on). The bot calls it only with the id of the Discord user who ran /sharing.`,
		response: linkSharingSchema,
		summary: "The sharing setting of a Discord link",
		tags: ["discord"],
	}),
	validate("header", discordUserHeaderSchema),
	async (c) =>
		c.json(await linkSharing(c.req.valid("header")[DISCORD_USER_HEADER]))
);

bot.put(
	"/link/sharing",
	describe({
		description: `${AUTH_NOTE} ${ID_NOTE} Sets whether other Discord members may see the player linked to this Discord account. The body carries the target state, so a repeat changes nothing. Without a link nothing is stored. The bot calls it only with the id of the Discord user who ran /sharing.`,
		response: linkSharingSchema,
		summary: "Turn sharing of a Discord link on or off",
		tags: ["discord"],
	}),
	validate("header", discordUserHeaderSchema),
	validate("json", setSharingSchema),
	async (c) => {
		const discordId = c.req.valid("header")[DISCORD_USER_HEADER];
		const state = await setLinkSharing(discordId, c.req.valid("json").shared);
		if (rolesEnabled) {
			await checkRolesSoon(discordId);
		}
		// What happened, never to whom.
		c.get("log")?.set({ discord: { sharing: state } });
		return c.json(state);
	}
);

bot.route("/", discordTicketRoutes(AUTH_NOTE, ID_NOTE));

bot.route("/", discordGameRoutes(AUTH_NOTE, ID_NOTE));
bot.route("/", discordWorldRoutes(AUTH_NOTE, ID_NOTE));
bot.route("/", discordCommunityRoutes(AUTH_NOTE));
bot.route("/", discordChatRoutes(AUTH_NOTE));

export const discordRoutes = new Hono<AppEnv>().route("/bot", bot);
