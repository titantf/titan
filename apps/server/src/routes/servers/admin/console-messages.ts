// One staff message to all game servers at once, from the live console
// (titantf/titan#2906). The same staff may send it as may send the console's
// common commands (./console), and a grant for some servers limits it to those.
import {
	SERVER_MESSAGE_SERVERS_MAX,
	SERVER_MESSAGE_SHOWS,
	SERVER_MESSAGE_STATES,
	type ServerMessageList,
} from "@hype/contracts/server-messages";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { assertConsole } from "../../../services/servers/console/access";
import {
	recentServerMessages,
	sendServerMessage,
} from "../../../services/servers/console/server-messages";

const showSchema = z.enum(SERVER_MESSAGE_SHOWS);
const listResponse = z.object({
	messages: z.array(
		z.object({
			at: z.string(),
			by: z.string(),
			id: z.string(),
			servers: z.array(
				z.object({ id: z.string(), state: z.enum(SERVER_MESSAGE_STATES) })
			),
			show: showSchema,
			text: z.string(),
		})
	),
});

const NOT_ALLOWED = { code: "CONSOLE_NOT_ALLOWED", status: 403 };

export const consoleMessageRoutes = new Hono<AppEnv>()
	/** GET /console/messages — the last messages, and which servers got them. */
	.get(
		"/console/messages",
		describe({
			errors: [NOT_ALLOWED],
			response: listResponse,
			summary: "The last staff messages to the servers, and who got them",
		}),
		requireRole("mod"),
		async (c) => {
			await assertConsole(c, "read");
			const messages = await recentServerMessages(staffActorOf(c));
			return c.json({ messages } satisfies ServerMessageList);
		}
	)
	/** POST /console/messages { text, show, servers } — send one message. */
	.post(
		"/console/messages",
		describe({
			errors: [
				{ code: "MESSAGE_REFUSED", status: 400 },
				NOT_ALLOWED,
				{ code: "OUTSIDE_STAFF_SCOPE", status: 403 },
				{ code: "NO_SERVER_ONLINE", status: 409 },
			],
			response: z.object({ id: z.string() }),
			status: 201,
			summary: "Send one message to the players on many servers",
		}),
		requireRole("mod"),
		rateLimit({ key: "servers.console.message", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate(
			"json",
			z.object({
				/** "all": every server the caller's staff role covers. */
				servers: z.union([
					z.literal("all"),
					z.array(objectId).min(1).max(SERVER_MESSAGE_SERVERS_MAX),
				]),
				show: showSchema,
				text: z.string().max(1000),
			})
		),
		async (c) => {
			await assertConsole(c, "send");
			return c.json(
				await sendServerMessage(staffActorOf(c), c.req.valid("json")),
				201
			);
		}
	);
