// Missions that players made in the Mission Maker and sent to staff
// (titantf/titan#1490): Workshop submissions with one status, their `result`.
// A staff vote accepts or declines them (/api/admin/workshop-reviews). Mods read
// them and ask for changes; admins and up pick where one plays when the vote
// accepts it, and test one on a server, because both name mission pools
// (./mission-pools). The places to choose from are GET /mission-pools/targets.
import { MISSION_SUBMISSION_ERROR_CODES } from "@hype/contracts/mission-submissions";
import {
	missionApproveBodySchema,
	missionPoolDecisionSchema,
	missionReasonBodySchema,
	missionSubmissionDetailSchema,
	missionSubmissionPageSchema,
	missionSubmissionsQuerySchema,
	missionTestBodySchema,
} from "@hype/contracts/mission-submissions-schemas";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import {
	listMissionSubmissions,
	missionSubmissionDetail,
} from "../../../services/servers/mission-submissions/admin";
import {
	askForChanges,
	proposeMission,
	testMission,
} from "../../../services/servers/mission-submissions/decide";
import {
	ALREADY_DECIDED,
	MISSION_NAME_TAKEN,
	NEEDS_FIXES,
	PLAYS_ELSEWHERE,
	SUBMISSION_CHANGED,
} from "../../../services/servers/mission-submissions/shared";
import { idParam } from "./shared";

const OWN_MISSION = {
	code: MISSION_SUBMISSION_ERROR_CODES.ownMission,
	status: 403,
};

/** What a pick and a test answer when the file can't go in a pool. */
const POOL_ERRORS = [
	OWN_MISSION,
	ALREADY_DECIDED,
	SUBMISSION_CHANGED,
	MISSION_NAME_TAKEN,
	NEEDS_FIXES,
];

export const missionSubmissionRoutes = new Hono<AppEnv>()
	.get(
		"/mission-submissions",
		describe({
			response: missionSubmissionPageSchema,
			summary: "Mission Maker missions sent to staff, by result",
		}),
		requireRole("mod"),
		validate("query", missionSubmissionsQuerySchema),
		async (c) => c.json(await listMissionSubmissions(c.req.valid("query")))
	)
	.get(
		"/mission-submissions/:id",
		describe({
			response: missionSubmissionDetailSchema,
			summary: "One sent mission with its waves, its file and who has the map",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json(await missionSubmissionDetail(c.req.valid("param").id))
	)
	.put(
		"/mission-submissions/:id/proposal",
		describe({
			errors: POOL_ERRORS,
			response: z.object({ reviewId: z.string() }),
			summary: "Pick where a sent mission plays when the staff vote accepts it",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", missionApproveBodySchema),
		async (c) =>
			c.json(
				await proposeMission(staffActorOf(c), {
					...c.req.valid("json"),
					id: c.req.valid("param").id,
				})
			)
	)
	.post(
		"/mission-submissions/:id/test",
		describe({
			errors: [...POOL_ERRORS, PLAYS_ELSEWHERE],
			response: missionPoolDecisionSchema,
			summary: "Save a sent mission to the pool of one server for a test",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", missionTestBodySchema),
		async (c) => {
			const { serverId, tier, version } = c.req.valid("json");
			return c.json(
				await testMission(staffActorOf(c), {
					id: c.req.valid("param").id,
					serverId,
					tier,
					version,
				})
			);
		}
	)
	.post(
		"/mission-submissions/:id/changes",
		describe({
			errors: [ALREADY_DECIDED, OWN_MISSION, SUBMISSION_CHANGED],
			response: missionSubmissionDetailSchema,
			summary: "Ask the maker of a sent mission for changes",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", missionReasonBodySchema),
		async (c) =>
			c.json(
				await askForChanges(staffActorOf(c), {
					...c.req.valid("json"),
					id: c.req.valid("param").id,
				})
			)
	);
