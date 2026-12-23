// "Submit for review" of a saved MvM mission (titantf/titan#1490), mounted at
// /api/tf2/creations/missions by ./index.ts. For the maker of the mission only.
//
//   GET    /:slug/submission  what the checks say now, and how it stands
//   POST   /:slug/submission  send it, or a new version of it, to staff
//   DELETE /:slug/submission  take it back while no decision is made
//
// A mission sent in is a Workshop submission (#1531), so POST has the texts and
// pictures of its page. Never the file: the server reads the saved mission and
// writes that itself. Staff review in ../servers/admin/mission-submissions.ts.
import { MISSION_SUBMISSIONS_PER_HOUR } from "@hype/contracts/mission-submissions";
import {
	missionSubmissionSchema,
	missionSubmissionStateSchema,
	missionSubmitBodySchema,
} from "@hype/contracts/mission-submissions-schemas";
import { slugSchema } from "@hype/contracts/tf2-creations/common";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	ALREADY_WAITING,
	MISSION_NAME_TAKEN,
	NEEDS_FIXES,
	NOT_ENOUGH_GEMS,
	TOO_MANY_OPEN,
} from "../../services/servers/mission-submissions/shared";
import {
	mySubmission,
	submitMission,
	withdrawSubmission,
} from "../../services/servers/mission-submissions/submit";
import { assertNotBanned } from "../chat/context";
import { actorOf } from "../workshop/schemas";

const tags = ["tf2-creations"];
const slugParam = z.object({ slug: slugSchema });

const NOT_FOUND = { code: "NOT_FOUND", status: 404 } as const;
const FORBIDDEN = { code: "FORBIDDEN", status: 403 } as const;

/** Per-account limits, by name, for the route tests. */
export const MISSION_SUBMISSION_RATE_LIMITS = {
	read: {
		key: "mission-submissions.read",
		max: 120,
		store: "memory",
		windowMs: 60_000,
	},
	send: {
		key: "mission-submissions.send",
		max: MISSION_SUBMISSIONS_PER_HOUR,
		windowMs: 3_600_000,
	},
	withdraw: {
		key: "mission-submissions.withdraw",
		max: MISSION_SUBMISSIONS_PER_HOUR,
		windowMs: 3_600_000,
	},
} as const;

export const playerMissionSubmissionRoutes = new Hono<AppEnv>()
	.get(
		"/:slug/submission",
		describe({
			errors: [FORBIDDEN, NOT_FOUND],
			response: missionSubmissionStateSchema,
			summary: "What the checks say about my mission, and how it stands",
			tags,
		}),
		requireUser,
		rateLimit(MISSION_SUBMISSION_RATE_LIMITS.read),
		validate("param", slugParam),
		validate("query", noQuerySchema),
		async (c) =>
			c.json(await mySubmission(c.req.valid("param").slug, currentUser(c).id))
	)
	.post(
		"/:slug/submission",
		describe({
			errors: [
				FORBIDDEN,
				NOT_ENOUGH_GEMS,
				NOT_FOUND,
				ALREADY_WAITING,
				MISSION_NAME_TAKEN,
				TOO_MANY_OPEN,
				NEEDS_FIXES,
			],
			response: missionSubmissionSchema,
			status: 201,
			summary: "Send my saved mission, or a new version of it, to staff",
			tags,
		}),
		requireUser,
		rateLimit(MISSION_SUBMISSION_RATE_LIMITS.send),
		idempotent(),
		validate("param", slugParam),
		validate("query", noQuerySchema),
		validate("json", missionSubmitBodySchema),
		async (c) => {
			assertNotBanned(c);
			const { slug } = c.req.valid("param");
			const submission = await submitMission(
				slug,
				actorOf(c),
				c.req.valid("json")
			);
			return c.json(submission, 201);
		}
	)
	.delete(
		"/:slug/submission",
		describe({
			errors: [FORBIDDEN, NOT_FOUND],
			response: z.object({ ok: z.literal(true) }),
			summary: "Take my mission out of review; its Workshop page stays",
			tags,
		}),
		requireUser,
		rateLimit(MISSION_SUBMISSION_RATE_LIMITS.withdraw),
		idempotent({ required: false }),
		validate("param", slugParam),
		validate("query", noQuerySchema),
		async (c) => {
			assertNotBanned(c);
			await withdrawSubmission(c.req.valid("param").slug, currentUser(c).id);
			return c.json({ ok: true as const });
		}
	);
