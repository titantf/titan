// Missions that players made in the Mission Maker and sent to staff
// (titantf/titan#1490): Workshop submissions with one status, their `result`.
// Mods read them, ask for changes and decline; admins and up approve and test,
// because both save the file to mission pools (./mission-pools). The places to
// choose from are GET /mission-pools/targets.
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

import { type AppEnv, requireRole, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import {
	listMissionSubmissions,
	missionSubmissionDetail,
} from "../../../services/servers/mission-submissions/admin";
import {
	approveMission,
	askForChanges,
	declineMission,
	testMission,
} from "../../../services/servers/mission-submissions/decide";
import {
	ALREADY_DECIDED,
	MISSION_NAME_TAKEN,
	NEEDS_FIXES,
	SUBMISSION_CHANGED,
} from "../../../services/servers/mission-submissions/shared";
import { idParam } from "./shared";

/** What approve and test answer when the file is not saved to a pool. */
const POOL_ERRORS = [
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
	.post(
		"/mission-submissions/:id/approve",
		describe({
			errors: POOL_ERRORS,
			response: missionPoolDecisionSchema,
			summary: "Approve a sent mission and save it to mission pools",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", missionApproveBodySchema),
		async (c) =>
			c.json(
				await approveMission(staffActorOf(c), {
					...c.req.valid("json"),
					id: c.req.valid("param").id,
				})
			)
	)
	.post(
		"/mission-submissions/:id/test",
		describe({
			errors: POOL_ERRORS,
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
			errors: [ALREADY_DECIDED, SUBMISSION_CHANGED],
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
	)
	.post(
		"/mission-submissions/:id/decline",
		describe({
			errors: [ALREADY_DECIDED, SUBMISSION_CHANGED],
			response: missionSubmissionDetailSchema,
			summary: "Decline a sent mission",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", missionReasonBodySchema),
		async (c) =>
			c.json(
				await declineMission(staffActorOf(c), {
					...c.req.valid("json"),
					id: c.req.valid("param").id,
				})
			)
	);
