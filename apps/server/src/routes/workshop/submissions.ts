// /api/workshop/submissions — community workshop.
//
//   GET    /?search&types&statuses&scope&items&maps&sort&page   (page result)
//          missions: &missionMaps&tiers&waves&rafmod
//   POST   /                     create (needs 10 gems; item: `placement`, ./placements);
//                                `attemptId`: one attempt is saved once (409);
//                                a mission is sent in by /api/tf2/creations/missions
//   GET    /:id[?view=0]
//   GET    /:id/mission-copy     the file of a mission, when its maker allows copies
//   PATCH  /:id                  edit + changelog (owner / mod)
//   DELETE /:id                  soft delete (mod)
//   POST   /:id/rating           {response: yes|no}
//   POST   /:id/close            take back your own; staff: take down an
//                                accepted one
//   POST   /:id/review           a closed one goes to a new staff vote (mod)
//
// Accepting and declining is a staff vote: /api/admin/workshop-reviews.
//
// Every mutation requires an Idempotency-Key.
import { WORKSHOP_MISSION_ERROR_CODES } from "@hype/contracts/workshop";
import { WORKSHOP_ALREADY_SUBMITTED } from "@hype/contracts/workshop-attempt";
import type { WorkshopPlacement } from "@hype/contracts/workshop-destinations";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { successLimit } from "../../lib/success-limit";
import { WorkshopError } from "../../services/workshop/common";
import { checkPlacement } from "../../services/workshop/destinations";
import { missionCopy } from "../../services/workshop/mission-copy";
import { createSubmission } from "../../services/workshop/submission-create";
import {
	getSubmissionDetail,
	listSubmissions,
} from "../../services/workshop/submission-queries";
import {
	closeSubmission,
	deleteSubmission,
	rateSubmission,
	reviewAgain,
	updateSubmission,
} from "../../services/workshop/submissions";
import { createPlacementBody } from "./placements";
import {
	actorOf,
	idParam,
	optionalActor,
	reasonBody,
	submissionBody,
	submissionEditBody,
	submissionListQuery,
	viewQuery,
} from "./schemas";

/** The `placement` sent with a new item, checked; undefined when none was sent. */
async function placementOf(
	body: unknown
): Promise<WorkshopPlacement | undefined> {
	const parsed = createPlacementBody.safeParse(body);
	if (!parsed.success) {
		throw new WorkshopError(
			422,
			"INVALID_PLACEMENT",
			"Pick where the item goes and its price."
		);
	}
	const { placement } = parsed.data;
	return placement ? await checkPlacement(placement) : undefined;
}

const missionCopyResponse = z.object({
	map: z.string(),
	name: z.string(),
	pop: z.string(),
});

const reviewAgainResponse = z.object({
	result: z.literal("pending"),
	reviewId: z.string(),
});

export const submissionRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ summary: "Workshop submissions (filtered, 30 per page)" }),
		validate("query", submissionListQuery),
		async (c) =>
			c.json(await listSubmissions(optionalActor(c), c.req.valid("query")))
	)
	.post(
		"/",
		describe({
			errors: [
				{
					code: WORKSHOP_ALREADY_SUBMITTED,
					description:
						"This `attemptId` was saved before: `details.id` is its submission.",
					status: 409,
				},
			],
			status: 201,
			summary: "Submit to the workshop",
		}),
		requireUser,
		idempotent(),
		successLimit({ key: "workshop.submit", max: 10, windowMs: 3_600_000 }),
		validate("json", submissionBody),
		async (c) => {
			const actor = actorOf(c);
			const { attemptId, ...input } = c.req.valid("json");
			// Where the item goes and its price there (#1352), checked first so
			// a pick that is not available creates nothing.
			const placement =
				input.type === "Item"
					? await placementOf(await c.req.json().catch(() => ({})))
					: undefined;
			return c.json(
				await createSubmission(actor, input, { attemptId, placement }),
				201
			);
		}
	)
	.get(
		"/:id",
		validate("param", idParam),
		validate("query", viewQuery),
		async (c) =>
			c.json(
				await getSubmissionDetail(c.req.valid("param").id, optionalActor(c), {
					countView: c.req.valid("query").view !== "0",
				})
			)
	)
	.get(
		"/:id/mission-copy",
		describe({
			errors: [
				{ code: WORKSHOP_MISSION_ERROR_CODES.copyNotAllowed, status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: missionCopyResponse,
			summary: "The file of a mission whose maker allows copies",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => c.json(await missionCopy(actorOf(c), c.req.valid("param").id))
	)
	.patch(
		"/:id",
		requireUser,
		rateLimit({ key: "workshop.edit", max: 30, windowMs: 3_600_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", submissionEditBody),
		async (c) => {
			const { changelog, lastChangeId, ...input } = c.req.valid("json");
			return c.json(
				await updateSubmission(
					actorOf(c),
					c.req.valid("param").id,
					input,
					changelog,
					lastChangeId
				)
			);
		}
	)
	.delete(
		"/:id",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await deleteSubmission(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/rating",
		requireUser,
		rateLimit({ key: "workshop.rate", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", z.object({ response: z.enum(["yes", "no"]) })),
		async (c) =>
			c.json(
				await rateSubmission(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").response === "yes"
				)
			)
	)
	.post(
		"/:id/close",
		requireUser,
		idempotent(),
		validate("param", idParam),
		validate("json", reasonBody),
		async (c) =>
			c.json(
				await closeSubmission(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").reason
				)
			)
	)
	.post(
		"/:id/review",
		describe({
			errors: [{ code: "NOT_CLOSED", status: 409 }],
			response: reviewAgainResponse,
			summary: "Put a closed submission to a new staff vote (mod)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await reviewAgain(actorOf(c), c.req.valid("param").id))
	);
