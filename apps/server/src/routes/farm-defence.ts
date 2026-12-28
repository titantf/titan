// Farm defence, the lane defence of Titan Farm. Mounted at /api/farm/defence
// by ./index.ts. The fight runs in the browser; the server issues runs, plays
// each finished run again through the shared engine and keeps the bests.
//
//   POST /runs { mode, day? }  user  issue a run on the day's or fresh waves,
//                                    or on those of the raid on your row
//   POST /runs/:id/finish { orders, ticks }  user  replay it, store the result
//   GET  /leaderboard                today's and all-time bests, top 25 + yours
import {
	DEFENCE_ERRORS,
	defenceFinishResultSchema,
	defenceFinishSchema,
	defenceLeaderboardSchema,
	defenceRunSchema,
	defenceStartSchema,
} from "@hype/contracts/farm-defence";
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
import { defenceLeaderboard } from "../services/farm/defence-board";
import { finishDefence, startDefence } from "../services/farm/defence-runs";
import { farmErrorDocs } from "../services/farm/errors";

/** A finish of the most orders a run may send is about 100 KiB of JSON. */
export const DEFENCE_FINISH_BODY_LIMIT = 128 * 1024;

const startLimit = rateLimit({
	key: "farm.defence.start",
	max: 20,
	windowMs: 60_000,
});
/** Replaying a long run takes real work, so this is the tighter limit. */
const finishLimit = rateLimit({
	key: "farm.defence.finish",
	max: 12,
	windowMs: 60_000,
});
const boardLimit = rateLimit({
	key: "farm.defence.leaderboard",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});

const finishBodyLimit = bodyLimit({
	maxSize: DEFENCE_FINISH_BODY_LIMIT,
	onError: (c) =>
		c.json(errorBody("PAYLOAD_TOO_LARGE", "Request body too large"), 413),
});

const runParam = z.object({ id: objectId });

export const farmDefenceRoutes = new Hono<AppEnv>()
	/** POST /api/farm/defence/runs { mode, day? } → the issued run (201). */
	.post(
		"/runs",
		describe({
			errors: [
				{ code: DEFENCE_ERRORS.dayClosed, status: 409 },
				{ code: DEFENCE_ERRORS.raidClosed, status: 409 },
				{ code: DEFENCE_ERRORS.raidElsewhere, status: 409 },
				...farmErrorDocs("noGuild", "noGuildLand"),
			],
			response: defenceRunSchema,
			status: 201,
			summary: "Start a Farm defence run: daily, free or a raid on guild land",
			tags: ["farm"],
		}),
		requireUser,
		startLimit,
		idempotent(),
		validate("json", defenceStartSchema),
		async (c) =>
			c.json(await startDefence(currentUser(c).id, c.req.valid("json")), 201)
	)
	/** POST /api/farm/defence/runs/:id/finish { orders, ticks } → the result. */
	.post(
		"/runs/:id/finish",
		describe({
			errors: [
				{ code: DEFENCE_ERRORS.notFound, status: 404 },
				{ code: DEFENCE_ERRORS.notYours, status: 403 },
				{ code: DEFENCE_ERRORS.finished, status: 409 },
				{ code: DEFENCE_ERRORS.expired, status: 410 },
				{ code: DEFENCE_ERRORS.rejected, status: 422 },
				{ code: "PAYLOAD_TOO_LARGE", status: 413 },
				...farmErrorDocs("busy", "profileNotFound"),
			],
			response: defenceFinishResultSchema,
			summary: "Finish a Farm defence run: the server plays it again",
			tags: ["farm"],
		}),
		requireUser,
		finishLimit,
		finishBodyLimit,
		idempotent(),
		validate("param", runParam),
		validate("json", defenceFinishSchema),
		async (c) =>
			c.json(
				await finishDefence(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	/** GET /api/farm/defence/leaderboard → { day, today, allTime }. */
	.get(
		"/leaderboard",
		describe({
			response: defenceLeaderboardSchema,
			summary: "Farm defence bests of today's challenge and of all time",
			tags: ["farm"],
		}),
		boardLimit,
		async (c) => c.json(await defenceLeaderboard(c.get("user")?.id ?? null))
	);
