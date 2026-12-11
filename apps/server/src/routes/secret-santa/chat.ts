// The anonymous chats, mounted at /api/secret-santa/threads.
//
//   GET  /:id/messages   user  a chat you are in (`?after=<message id>` when polling)
//   POST /:id/messages   user  send a message (10 per minute)
//   POST /:id/report     user  report the chat; staff may read it from then on
import type { SantaThreadView } from "@hype/contracts/secret-santa";
import { SANTA_CHAT_PER_MINUTE } from "@hype/contracts/secret-santa";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	forbidden,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	postMessage,
	readThread,
	reportThread,
} from "../../services/secret-santa/chat";
import {
	idParam,
	messageBody,
	messagesQuery,
	postedSchema,
	reportBody,
	reportedSchema,
	threadSchema,
} from "./schemas";
import { actorOf, TAGS } from "./shared";

const chatLimit = rateLimit({
	key: "santa.chat",
	max: SANTA_CHAT_PER_MINUTE,
	windowMs: 60_000,
});
const reportLimit = rateLimit({
	key: "santa.report",
	max: 5,
	windowMs: 3_600_000,
});

export const santaChatRoutes = new Hono<AppEnv>()
	.get(
		"/:id/messages",
		describe({
			errors: [{ code: "THREAD_NOT_FOUND", status: 404 }],
			response: threadSchema,
			summary: "Messages of a Secret Santa chat you are in",
			tags: TAGS,
		}),
		requireUser,
		validate("param", idParam),
		validate("query", messagesQuery),
		async (c) => {
			const body: SantaThreadView = await readThread(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("query").after,
				new Date()
			);
			return c.json(body);
		}
	)
	.post(
		"/:id/messages",
		describe({
			errors: [
				{ code: "THREAD_NOT_FOUND", status: 404 },
				{ code: "THREAD_CLOSED", status: 409 },
			],
			response: postedSchema,
			status: 201,
			summary: "Send a message in a Secret Santa chat",
			tags: TAGS,
		}),
		requireUser,
		chatLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", messageBody),
		async (c) => {
			// Like the site chat: a banned account may read, not write.
			if ((currentUser(c) as { banned?: boolean | null }).banned) {
				throw forbidden("You are banned.");
			}
			const message = await postMessage(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").text,
				new Date()
			);
			return c.json({ message }, 201);
		}
	)
	.post(
		"/:id/report",
		describe({
			errors: [
				{ code: "THREAD_NOT_FOUND", status: 404 },
				{ code: "ALREADY_REPORTED", status: 409 },
			],
			response: reportedSchema,
			status: 201,
			summary: "Report a Secret Santa chat to staff",
			tags: TAGS,
		}),
		requireUser,
		reportLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", reportBody),
		async (c) =>
			c.json(
				await reportThread(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason,
					new Date()
				),
				201
			)
	);
