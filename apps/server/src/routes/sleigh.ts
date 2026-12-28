// Smissmas Sleigh Run, the arcade game of every December. Mounted at
// /api/sleigh by ./index.ts. The flight runs in the browser; the server issues
// runs (in December only), flies each finished run again through the shared
// engine and keeps the bests of every year.
//
//   POST /runs { mode, day? }  user  issue a run on the day's or a fresh route
//   POST /runs/:id/finish { steers, throws, ticks }  user  replay it, store it
//   GET  /leaderboard?year=          today's route and a December, top 25 + yours
import {
	SLEIGH_ERRORS,
	sleighBoardQuerySchema,
	sleighFinishResultSchema,
	sleighFinishSchema,
	sleighLeaderboardSchema,
	sleighRunSchema,
	sleighStartSchema,
} from "@hype/contracts/sleigh";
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
import { sleighLeaderboard } from "../services/sleigh/board";
import { finishSleigh, startSleigh } from "../services/sleigh/runs";

/** A finish of the most moves a run may send is about 110 KiB of JSON. */
export const SLEIGH_FINISH_BODY_LIMIT = 128 * 1024;

const startLimit = rateLimit({
	key: "sleigh.start",
	max: 20,
	windowMs: 60_000,
});
const finishLimit = rateLimit({
	key: "sleigh.finish",
	max: 12,
	windowMs: 60_000,
});
const boardLimit = rateLimit({
	key: "sleigh.leaderboard",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

const finishBodyLimit = bodyLimit({
	maxSize: SLEIGH_FINISH_BODY_LIMIT,
	onError: (c) =>
		c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413),
});

const runParam = z.object({ id: objectId });

export const sleighRoutes = new Hono<AppEnv>()
	/** POST /api/sleigh/runs { mode, day? } → the issued run (201). */
	.post(
		"/runs",
		describe({
			errors: [
				{ code: SLEIGH_ERRORS.seasonClosed, status: 409 },
				{ code: SLEIGH_ERRORS.dayClosed, status: 409 },
			],
			response: sleighRunSchema,
			status: 201,
			summary: "Start a Smissmas Sleigh Run on today's or a fresh route",
			tags: ["sleigh"],
		}),
		requireUser,
		startLimit,
		idempotent(),
		validate("json", sleighStartSchema),
		async (c) =>
			c.json(await startSleigh(currentUser(c).id, c.req.valid("json")), 201)
	)
	/** POST /api/sleigh/runs/:id/finish { steers, throws, ticks } → the result. */
	.post(
		"/runs/:id/finish",
		describe({
			errors: [
				{ code: SLEIGH_ERRORS.notFound, status: 404 },
				{ code: SLEIGH_ERRORS.notYours, status: 403 },
				{ code: SLEIGH_ERRORS.finished, status: 409 },
				{ code: SLEIGH_ERRORS.expired, status: 410 },
				{ code: SLEIGH_ERRORS.rejected, status: 422 },
				{ code: "PAYLOAD_TOO_LARGE", status: 413 },
			],
			response: sleighFinishResultSchema,
			summary: "Finish a Smissmas Sleigh Run: the server flies it again",
			tags: ["sleigh"],
		}),
		requireUser,
		finishLimit,
		finishBodyLimit,
		idempotent(),
		validate("param", runParam),
		validate("json", sleighFinishSchema),
		async (c) =>
			c.json(
				await finishSleigh(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	/** GET /api/sleigh/leaderboard?year= → this December's or an earlier one. */
	.get(
		"/leaderboard",
		describe({
			response: sleighLeaderboardSchema,
			summary: "Smissmas Sleigh Run bests of today's route and of a December",
			tags: ["sleigh"],
		}),
		boardLimit,
		validate("query", sleighBoardQuerySchema),
		async (c) =>
			c.json(
				await sleighLeaderboard(c.get("user")?.id ?? null, {
					year: c.req.valid("query").year,
				})
			)
	);
