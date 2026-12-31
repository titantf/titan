// "Challenge now" (#1894), a signed-in player: an empty server changes to the
// mission or map they ask for, is kept for them, and the site connects them.
//   GET  /api/servers/challenge          where I stand (reads only)
//   GET  /api/servers/challenge/targets  what can be asked for (public)
//   POST /api/servers/challenge          { pings, target, title } ask for it
//   POST /api/servers/challenge/check    take my request further
//   POST /api/servers/challenge/leave    end it, give the server back
import {
	challengeInputSchema,
	challengeStateSchema,
	challengeTargetsSchema,
} from "@hype/contracts/challenge-now";
import { mongoose } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppContext,
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	type Challenger,
	checkChallenge,
	leaveChallenge,
	readChallenge,
	startChallenge,
} from "../../services/servers/challenge-now/service";
import { challengeTargets } from "../../services/servers/challenge-now/targets";
import { leaveQueue } from "../../services/servers/queue/service";
import { assertNotBanned } from "../chat/context";

const HOUR_MS = 60 * 60_000;

const playerOf = (c: AppContext): Challenger => ({
	steamId: currentProfile(c).steamId,
	userId: new mongoose.Types.ObjectId(currentUser(c).id),
});

export const challengeRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: challengeStateSchema,
			summary: "My Challenge now request",
		}),
		requireUser,
		async (c) => c.json(await readChallenge(playerOf(c)))
	)
	.get(
		"/targets",
		describe({
			response: challengeTargetsSchema,
			summary: "Maps and missions Challenge now can start",
		}),
		async (c) => {
			const targets = await challengeTargets();
			// The same for everybody, and the pages keep it five minutes. What is
			// asked for is checked again when a player presses the button.
			cacheFor(c, 60, { staleWhileRevalidate: 240 });
			return c.json(targets);
		}
	)
	.post(
		"/",
		describe({
			response: challengeStateSchema,
			summary: "Ask for a server with this mission or map",
		}),
		requireUser,
		// Each one can change a server's map.
		rateLimit({ key: "servers.challenge", max: 20, windowMs: HOUR_MS }),
		validate("json", challengeInputSchema),
		async (c) => {
			assertNotBanned(c);
			const player = playerOf(c);
			const state = await startChallenge(player, c.req.valid("json"));
			// One way to a server at a time.
			await leaveQueue(player);
			return c.json(state);
		}
	)
	.post(
		"/check",
		describe({
			response: challengeStateSchema,
			summary: "Take my Challenge now request further",
		}),
		requireUser,
		rateLimit({ key: "servers.challengeCheck", max: 60, windowMs: 60_000 }),
		async (c) => c.json(await checkChallenge(playerOf(c)))
	)
	.post(
		"/leave",
		describe({
			response: z.object({ ok: z.literal(true) }),
			summary: "End my Challenge now request",
		}),
		requireUser,
		rateLimit({ key: "servers.challengeLeave", max: 120, windowMs: HOUR_MS }),
		async (c) => {
			await leaveChallenge(playerOf(c));
			return c.json({ ok: true as const });
		}
	);
