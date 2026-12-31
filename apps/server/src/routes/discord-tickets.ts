// The Discord bot's ticket routes, under /api/discord/bot (routes/discord.ts,
// which checks the bot's token first).
//
//   POST /bot/tickets            open a bug report or ticket for a linked user
//   POST /bot/relays/claim       staff replies and closes to send as DMs
//   POST /bot/relays/:id         one was sent, or cannot be
//   POST /bot/relays/release     some were fetched and not tried
import { Hono } from "hono";

import { type AppEnv, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import {
	DISCORD_USER_HEADER,
	discordUserHeaderSchema,
} from "../services/discord-bot/schemas";
import {
	chatTicketAnswer,
	discordTicketBody,
} from "../services/support/chat-ticket-schemas";
import { openDiscordTicket } from "../services/support/chat-tickets";
import { relayRoutes } from "./support/relays";

export const discordTicketRoutes = (authNote: string, idNote: string) =>
	new Hono<AppEnv>()
		.post(
			"/tickets",
			describe({
				description: `${authNote} ${idNote} Opens a bug report or a support ticket for the website account linked to this Discord account, as if it was written on the website (same limit of new tickets). Files are fetched from Discord and kept with the ticket: up to three pictures, short videos (MP4, MOV, WebM) or text logs of at most 10 MiB each, recognised by their content; any other file is left out and named in skipped. Without a linked account the answer is status "not_linked", for a banned account "banned", and nothing is stored. With an Idempotency-Key header, a retry of the same request opens nothing new and gets the first answer again.`,
				response: chatTicketAnswer,
				summary: "Open a ticket or bug report from Discord",
				tags: ["discord"],
			}),
			// A bot retry after a timeout opens the ticket once (the key is the
			// bot's own, per Discord account).
			idempotent({
				required: false,
				subject: (c) =>
					`discord-bot:${c.req.header(DISCORD_USER_HEADER) ?? ""}`,
			}),
			validate("header", discordUserHeaderSchema),
			validate("json", discordTicketBody),
			async (c) => {
				const answer = await openDiscordTicket(
					c.req.valid("header")[DISCORD_USER_HEADER],
					c.req.valid("json")
				);
				// What happened, never to whom.
				c.get("log")?.set({
					discord: {
						ticket: { skipped: answer.skipped.length, status: answer.status },
					},
				});
				return c.json(answer);
			}
		)
		.route(
			"/relays",
			relayRoutes("discord", { auth: authNote, tag: "discord" })
		);
