// Tickets from Steam chat: the Steam bot (apps/trade-bot/src/tickets-chat.ts)
// opens one for a friend who writes "!bug ..." or "!ticket ..." and passes the
// staff replies back. Mounted at /api/tradebot/chat by ./index.ts.
//
//   POST /tickets         { steamId, kind, message }
//   POST /relays/claim    staff replies and closes to send in chat
//   POST /relays/:id      { sent }
//
// The same bot, token and key as its payment routes (services/tradebot/auth.ts:
// bearer token, HMAC, timestamp, single-use nonce), so TRADEBOT_ENABLED=false
// or unset secrets turn these routes off too (503).
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import { type AppEnv, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe, documentAuth } from "../lib/route-meta";
import {
	chatTicketAnswer,
	chatTicketBody,
} from "../services/support/chat-ticket-schemas";
import { openSteamTicket } from "../services/support/chat-tickets";
import { botAuth, mongoNonceStore } from "../services/tradebot/auth";
import { botApiSecrets, liveTradebotConfig } from "../services/tradebot/config";
import { relayRoutes } from "./support/relays";

const AUTH_NOTE =
	"Server-to-server (the Steam bot): the same bearer token and signed request as the trade bot's payment routes.";

const config = liveTradebotConfig(ENV);

export const steamChatRoutes = new Hono<AppEnv>();

steamChatRoutes.use(
	"*",
	documentAuth({ role: "steam-chat", schemes: ["bearer"] }),
	botAuth({
		nonces: mongoNonceStore,
		onReject: (c, code) => {
			c.get("log")?.set({ steamChat: { action: "bot.auth.reject", code } });
			c.get("log")?.setLevel("warn");
		},
		secrets: () => botApiSecrets(config),
	})
);

steamChatRoutes.post(
	"/tickets",
	describe({
		description: `${AUTH_NOTE} Opens a bug report or a support ticket for the website account of this Steam account, as if it was written on the website (same limit of new tickets). A Steam account that never signed in on the website gets status "not_linked", a banned account "banned", and nothing is stored. With an Idempotency-Key header, a retry of the same request opens nothing new and gets the first answer again.`,
		response: chatTicketAnswer,
		summary: "Open a ticket or bug report from Steam chat",
		tags: ["tradebot"],
	}),
	// A bot retry after a timeout opens the ticket once (the Steam id is in
	// the body, so a key sent again for another player is refused).
	idempotent({ required: false, subject: () => "steam-chat" }),
	validate(
		"json",
		chatTicketBody.extend({
			steamId: z.string().refine(isSteamId64, "Invalid SteamID64"),
		})
	),
	async (c) => {
		const { steamId, ...body } = c.req.valid("json");
		const answer = await openSteamTicket(steamId, body);
		c.get("log")?.set({ steamChat: { ticket: answer.status } });
		return c.json(answer);
	}
);

steamChatRoutes.route(
	"/relays",
	relayRoutes("steam", { auth: AUTH_NOTE, tag: "tradebot" })
);
