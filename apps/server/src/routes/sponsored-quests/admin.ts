// Staff side of sponsored quests, mounted at /api/sponsored-quests/admin.
// Moderators and above; every action goes through logStaffAction.
//
//   GET  /queue?tab=pending|live|ended   the review queue
//   POST /:id/approve   { reason }   pending -> live
//   POST /:id/reject    { reason }   pending -> rejected, full refund
//   POST /:id/takedown  { reason }   closed at once, all not paid goes back
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	sponsoredQuestActionResultSchema,
	sponsoredQuestIdParamSchema,
	sponsoredQuestQueuePageSchema,
	sponsoredQuestQueueQuerySchema,
} from "@hype/contracts/sponsored-quests";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { SPONSORED_QUEST_ERRORS as E } from "../../services/sponsored-quests/errors";
import { sponsoredQuestQueue } from "../../services/sponsored-quests/read";
import {
	approveSponsoredQuest,
	rejectSponsoredQuest,
	takeDownSponsoredQuest,
} from "../../services/sponsored-quests/review";

const TAGS = ["sponsored-quests"];

const actionLimit = rateLimit({
	key: "sponsored-quests.staff",
	max: 120,
	windowMs: 60 * 1000,
});

export const sponsoredQuestAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get(
		"/queue",
		describe({
			response: sponsoredQuestQueuePageSchema,
			summary: "Staff queue of sponsored quests (pending, live, ended)",
			tags: TAGS,
		}),
		validate("query", sponsoredQuestQueueQuerySchema),
		async (c) => c.json(await sponsoredQuestQueue(c.req.valid("query")))
	)
	.post(
		"/:id/approve",
		describe({
			errors: [E.notFound, E.notEligible, E.ownQuest, E.wrongState],
			response: sponsoredQuestActionResultSchema,
			summary: "Approve a sponsored quest (players can get it)",
			tags: TAGS,
		}),
		actionLimit,
		idempotent(),
		validate("param", sponsoredQuestIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await approveSponsoredQuest(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/reject",
		describe({
			errors: [E.notFound, E.wrongState],
			response: sponsoredQuestActionResultSchema,
			summary: "Reject a sponsored quest (everything goes back)",
			tags: TAGS,
		}),
		actionLimit,
		idempotent(),
		validate("param", sponsoredQuestIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await rejectSponsoredQuest(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/takedown",
		describe({
			errors: [E.notFound, E.ownQuest, E.wrongState],
			response: sponsoredQuestActionResultSchema,
			summary: "Take down a sponsored quest (all that is not paid goes back)",
			tags: TAGS,
		}),
		actionLimit,
		idempotent(),
		validate("param", sponsoredQuestIdParamSchema),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await takeDownSponsoredQuest(
					c.req.valid("param").id,
					staffActorOf(c),
					c.req.valid("json").reason
				)
			)
	);
