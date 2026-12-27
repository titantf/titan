// The chat of a party (titantf/titan#2202), under /api/servers/party/chat.
// Shapes: packages/contracts/src/party-chat.ts.
import {
	partyChatInputSchema,
	partyChatReadInputSchema,
} from "@hype/contracts/party-chat";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	readPartyChat,
	readUpTo,
	writeToParty,
} from "../../services/servers/party/chat";
import { assertNotBanned } from "../chat/context";
import { partyChatReadResponse, partyChatResponse } from "./party-chat-schemas";
import { partyPlayerOf } from "./party-player";

export const partyChatRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ response: partyChatResponse, summary: "The chat of my party" }),
		requireUser,
		async (c) => {
			c.header("Cache-Control", "no-store");
			return c.json(await readPartyChat(partyPlayerOf(c)));
		}
	)
	.post(
		"/",
		describe({ response: partyChatResponse, summary: "Write to my party" }),
		requireUser,
		rateLimit({ key: "servers.partyChat", max: 8, windowMs: 10_000 }),
		idempotent(),
		validate("json", partyChatInputSchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await writeToParty(partyPlayerOf(c), c.req.valid("json").text)
			);
		}
	)
	.post(
		"/read",
		describe({
			response: partyChatReadResponse,
			summary: "I have read my party's chat up to a line",
		}),
		requireUser,
		rateLimit({ key: "servers.partyChatRead", max: 60, windowMs: 60_000 }),
		validate("json", partyChatReadInputSchema),
		async (c) => {
			await readUpTo(partyPlayerOf(c), c.req.valid("json").last);
			return c.json({ ok: true });
		}
	);
