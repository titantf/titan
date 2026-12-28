// Work package: climb (The Climb, an arcade game). Mounted at /api/climb by
// ./index.ts. The game runs in the browser; the server issues runs, replays
// each finished run through the shared engine and keeps the bests.
//
//   GET  /look               user  the saved class and team (null before a save)
//   PUT  /look { cls, team } user  save the class and team
//   POST /runs { mode, day? }      user  issue a run on the day's or a fresh tower
//   POST /runs/:id/finish { cls, steps }  user  replay the steps, store the floor
//   GET  /leaderboard              today's and all-time bests, top 25 + your row
import {
	CLIMB_ERRORS,
	climbFinishResultSchema,
	climbFinishSchema,
	climbLeaderboardSchema,
	climbLookResultSchema,
	climbLookSchema,
	climbRunSchema,
	climbStartSchema,
} from "@hype/contracts/climb";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	errorBody,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { climbLeaderboard } from "../services/climb/leaderboard";
import { getLook, setLook } from "../services/climb/look";
import { finishRun, startRun } from "../services/climb/runs";

/** A finish of the most steps a run may send is about 100 KiB of JSON. */
export const CLIMB_FINISH_BODY_LIMIT = 128 * 1024;

const startLimit = rateLimit({ key: "climb.start", max: 30, windowMs: 60_000 });
const finishLimit = rateLimit({
	key: "climb.finish",
	max: 30,
	windowMs: 60_000,
});
const lookLimit = rateLimit({
	key: "climb.look",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});
const boardLimit = rateLimit({
	key: "climb.leaderboard",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

const finishBodyLimit = bodyLimit({
	maxSize: CLIMB_FINISH_BODY_LIMIT,
	onError: (c) =>
		c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413),
});

const runParam = z.object({ id: objectId });

export const climbRoutes = new Hono<AppEnv>()
	/** GET /api/climb/look → { look } (null before the player saved one). */
	.get(
		"/look",
		describe({
			response: climbLookResultSchema,
			summary: "Your saved Climb class and team",
			tags: ["climb"],
		}),
		requireUser,
		async (c) => c.json({ look: await getLook(currentUser(c).id) })
	)
	/** PUT /api/climb/look { cls, team } → { look }. */
	.put(
		"/look",
		describe({
			response: climbLookResultSchema,
			summary: "Save the class and team you climb as",
			tags: ["climb"],
		}),
		requireUser,
		lookLimit,
		validate("json", climbLookSchema),
		async (c) =>
			c.json({
				look: await setLook(currentUser(c).id, c.req.valid("json")),
			})
	)
	/** POST /api/climb/runs { mode, day? } → the issued run (201). */
	.post(
		"/runs",
		describe({
			errors: [{ code: CLIMB_ERRORS.dayClosed, status: 409 }],
			response: climbRunSchema,
			status: 201,
			summary: "Start a Climb run on the daily or a fresh tower",
			tags: ["climb"],
		}),
		requireUser,
		startLimit,
		idempotent(),
		validate("json", climbStartSchema),
		async (c) =>
			c.json(await startRun(currentUser(c).id, c.req.valid("json")), 201)
	)
	/** POST /api/climb/runs/:id/finish { cls, steps } → the replayed result. */
	.post(
		"/runs/:id/finish",
		describe({
			errors: [
				{ code: CLIMB_ERRORS.notFound, status: 404 },
				{ code: CLIMB_ERRORS.notYours, status: 403 },
				{ code: CLIMB_ERRORS.finished, status: 409 },
				{ code: CLIMB_ERRORS.expired, status: 410 },
				{ code: CLIMB_ERRORS.rejected, status: 422 },
				{ code: "PAYLOAD_TOO_LARGE", status: 413 },
			],
			response: climbFinishResultSchema,
			summary: "Finish a Climb run: the server replays the steps",
			tags: ["climb"],
		}),
		requireUser,
		finishLimit,
		finishBodyLimit,
		idempotent(),
		validate("param", runParam),
		validate("json", climbFinishSchema),
		async (c) =>
			c.json(
				await finishRun(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	/** GET /api/climb/leaderboard → { day, today, allTime }. */
	.get(
		"/leaderboard",
		describe({
			response: climbLeaderboardSchema,
			summary: "Climb bests of today's tower and of all time",
			tags: ["climb"],
		}),
		boardLimit,
		async (c) => c.json(await climbLeaderboard(c.get("user")?.id ?? null))
	);
