// The server queue (#510), a signed-in player: wait for a playlist until
// enough players do, then everybody connects to the same server. A party's
// leader queues for the whole party (./party.ts).
//   GET  /api/servers/queue        where I stand (reads only)
//   POST /api/servers/queue        { serverIds, title, target } join it
//   POST /api/servers/queue/check  keep my place, match who can go
//   POST /api/servers/queue/leave  leave it, or give a kept place back
import {
	serverQueueJoinInputSchema,
	serverQueueStateSchema,
} from "@hype/contracts/server-queue";
import { mongoose } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppContext,
	type AppEnv,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { leaveChallenge } from "../../services/servers/challenge-now/service";
import {
	checkQueue,
	joinQueue,
	leaveQueue,
	type QueuePlayer,
	readQueue,
} from "../../services/servers/queue/service";
import { assertNotBanned } from "../chat/context";

const playerOf = (c: AppContext): QueuePlayer => ({
	steamId: currentProfile(c).steamId,
	userId: new mongoose.Types.ObjectId(currentUser(c).id),
});

export const queueRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: serverQueueStateSchema,
			summary: "My place in the server queue",
		}),
		requireUser,
		async (c) => c.json(await readQueue(playerOf(c)))
	)
	.post(
		"/",
		describe({
			response: serverQueueStateSchema,
			summary: "Join the server queue",
		}),
		requireUser,
		rateLimit({ key: "servers.queue", max: 120, windowMs: 60 * 60_000 }),
		validate("json", serverQueueJoinInputSchema),
		async (c) => {
			assertNotBanned(c);
			const state = await joinQueue(playerOf(c), c.req.valid("json"));
			// One way to a server at a time (#1894).
			await leaveChallenge(playerOf(c));
			return c.json(state);
		}
	)
	.post(
		"/check",
		describe({
			response: serverQueueStateSchema,
			summary: "Keep my place in the server queue",
		}),
		requireUser,
		rateLimit({ key: "servers.queueCheck", max: 60, windowMs: 60_000 }),
		async (c) => c.json(await checkQueue(playerOf(c)))
	)
	.post(
		"/leave",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "Leave the server queue",
		}),
		requireUser,
		rateLimit({ key: "servers.queueLeave", max: 120, windowMs: 60 * 60_000 }),
		async (c) => {
			await leaveQueue(playerOf(c));
			return c.json({ ok: true as const });
		}
	);
