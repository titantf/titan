// Fort Fortune (`/arcade/fortune`). Mounted at /api/fortune by ./index.ts.
// Behind the `fortune` flag: while it is off every route answers 404 like a
// route that does not exist. The client sends only choices; every roll, pick
// and amount is the server's (services/fortune).
//
//   GET  /                     user  the player's game
//   POST /spin { bet }         user  one pull of the reels
//   POST /check-in             user  daily bonus spins, once per UTC day
//   POST /build { landmarkId } user  next stage of a landmark
//   POST /repair { landmarkId } user  repair a damaged landmark
//   POST /attack { landmarkId } user  play the pending attack
//   POST /attack/target { steamId } user  switch the attack to a friend or revenge target
//   POST /raid/pick { spot }   user  open one crate of the pending raid
//   POST /hits/read            user  mark the hits log read
//   GET  /leaderboard          user  players by stars, and your place
//   GET  /players/:steamId     user  another player's map
import {
	fortuneAttackResultSchema,
	fortuneAttackTargetResultSchema,
	fortuneBuildResultSchema,
	fortuneCheckInResultSchema,
	fortuneHitsReadResultSchema,
	fortuneLandmarkSchema,
	fortuneLeaderboardSchema,
	fortunePlayerViewSchema,
	fortuneRaidPickResultSchema,
	fortuneRaidPickSchema,
	fortuneSpinResultSchema,
	fortuneSpinSchema,
	fortuneStateSchema,
	fortuneSteamIdParamSchema,
	fortuneTargetSchema,
} from "@hype/contracts/fortune";
import { Hono } from "hono";

import { requireFlag } from "../lib/flags";
import type { AppEnv } from "../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { fortuneErrorDocs } from "../services/fortune/errors";
import {
	attackFortune,
	buildFortune,
	checkInFortune,
	getFortune,
	pickFortuneCrate,
	readFortuneHits,
	repairFortune,
	spinFortune,
	switchFortuneTarget,
} from "../services/fortune/fortune";
import {
	fortuneLeaderboard,
	fortunePlayerView,
} from "../services/fortune/leaderboard";

const TAGS = ["fortune"];

/** One bucket for every move of a player (a spin is one request). */
const playLimit = rateLimit({
	key: "fortune.action",
	max: 120,
	windowMs: 60_000,
});
/** Reads of other players. */
const lookLimit = rateLimit({ key: "fortune.look", max: 60, windowMs: 60_000 });

const BUSY = ["FORTUNE_BUSY", "PROFILE_NOT_FOUND"] as const;

export const fortuneRoutes = new Hono<AppEnv>()
	.use(requireFlag("fortune"))
	.get(
		"/",
		describe({
			errors: fortuneErrorDocs("PROFILE_NOT_FOUND"),
			response: fortuneStateSchema,
			summary:
				"Your game: spins, coins, map, Ubers, hits and any pending action",
			tags: TAGS,
		}),
		requireUser,
		async (c) => c.json(await getFortune(currentUser(c).id))
	)
	.post(
		"/spin",
		describe({
			errors: fortuneErrorDocs("NO_SPINS", "PENDING_ACTION", ...BUSY),
			response: fortuneSpinResultSchema,
			summary: "Spin the reels with a bet of 1, 2, 3 or 5 spins",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneSpinSchema),
		async (c) =>
			c.json(await spinFortune(currentUser(c).id, c.req.valid("json").bet))
	)
	.post(
		"/check-in",
		describe({
			errors: fortuneErrorDocs("ALREADY_CHECKED_IN", ...BUSY),
			response: fortuneCheckInResultSchema,
			summary: "Daily check-in: bonus spins, once per UTC day",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		async (c) => c.json(await checkInFortune(currentUser(c).id))
	)
	.post(
		"/build",
		describe({
			errors: fortuneErrorDocs(
				"LANDMARK_NOT_FOUND",
				"LANDMARK_DAMAGED",
				"LANDMARK_FINISHED",
				"NO_COINS",
				...BUSY
			),
			response: fortuneBuildResultSchema,
			summary: "Build the next stage of a landmark on your map with coins",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneLandmarkSchema),
		async (c) =>
			c.json(
				await buildFortune(currentUser(c).id, c.req.valid("json").landmarkId)
			)
	)
	.post(
		"/repair",
		describe({
			errors: fortuneErrorDocs(
				"LANDMARK_NOT_FOUND",
				"LANDMARK_NOT_DAMAGED",
				"NO_COINS",
				...BUSY
			),
			response: fortuneBuildResultSchema,
			summary: "Repair a damaged landmark on your map with coins",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneLandmarkSchema),
		async (c) =>
			c.json(
				await repairFortune(currentUser(c).id, c.req.valid("json").landmarkId)
			)
	)
	.post(
		"/attack",
		describe({
			errors: fortuneErrorDocs(
				"NO_PENDING_ATTACK",
				"LANDMARK_NOT_FOUND",
				"NOT_ATTACKABLE",
				"PLAYER_NOT_FOUND",
				...BUSY
			),
			response: fortuneAttackResultSchema,
			summary: "Play your pending attack on one landmark of the target's map",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneLandmarkSchema),
		async (c) =>
			c.json(
				await attackFortune(currentUser(c).id, c.req.valid("json").landmarkId)
			)
	)
	.post(
		"/attack/target",
		describe({
			errors: fortuneErrorDocs(
				"NO_PENDING_ATTACK",
				"CANNOT_TARGET_SELF",
				"PLAYER_NOT_FOUND",
				"TARGET_NOT_ALLOWED",
				"TARGET_PROTECTED",
				...BUSY
			),
			response: fortuneAttackTargetResultSchema,
			summary:
				"Switch your pending attack to a friend or a player who hit you this week",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneTargetSchema),
		async (c) =>
			c.json(
				await switchFortuneTarget(
					currentUser(c).id,
					c.req.valid("json").steamId
				)
			)
	)
	.post(
		"/raid/pick",
		describe({
			errors: fortuneErrorDocs("NO_PENDING_RAID", "CRATE_OPENED", ...BUSY),
			response: fortuneRaidPickResultSchema,
			summary: "Open one crate of your pending raid",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		validate("json", fortuneRaidPickSchema),
		async (c) =>
			c.json(
				await pickFortuneCrate(currentUser(c).id, c.req.valid("json").spot)
			)
	)
	.post(
		"/hits/read",
		describe({
			errors: fortuneErrorDocs(...BUSY),
			response: fortuneHitsReadResultSchema,
			summary: "Mark the log of who hit you as read",
			tags: TAGS,
		}),
		requireUser,
		playLimit,
		idempotent(),
		async (c) => c.json(await readFortuneHits(currentUser(c).id))
	)
	.get(
		"/leaderboard",
		describe({
			response: fortuneLeaderboardSchema,
			summary: "Players by stars (landmark stages built), and your own place",
			tags: TAGS,
		}),
		requireUser,
		lookLimit,
		async (c) => c.json(await fortuneLeaderboard(currentUser(c).id))
	)
	.get(
		"/players/:steamId",
		describe({
			errors: fortuneErrorDocs("PLAYER_NOT_FOUND"),
			response: fortunePlayerViewSchema,
			summary: "Another player's map as it stands",
			tags: TAGS,
		}),
		requireUser,
		lookLimit,
		validate("param", fortuneSteamIdParamSchema),
		async (c) => c.json(await fortunePlayerView(c.req.valid("param").steamId))
	);
