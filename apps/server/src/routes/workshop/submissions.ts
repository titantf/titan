// /api/workshop/submissions — community workshop.
//
//   GET    /?search&types&statuses&scope&items&maps&sort&page   (page result)
//   POST   /                     create (needs 10 gems)
//   GET    /:id[?view=0]
//   PATCH  /:id                  edit + changelog (owner / mod)
//   DELETE /:id                  soft delete (mod)
//   POST   /:id/rating           {response: yes|no}
//   POST   /:id/close|accept
//   GET    /:id/comments         discussion (cursor, oldest first)
//   POST   /:id/comments
//
// Every mutation requires an Idempotency-Key.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireRole, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	addSubmissionComment,
	listSubmissionComments,
} from "../../services/workshop/comments";
import {
	getSubmissionDetail,
	listSubmissions,
} from "../../services/workshop/submission-queries";
import {
	acceptSubmission,
	closeSubmission,
	createSubmission,
	deleteSubmission,
	rateSubmission,
	updateSubmission,
} from "../../services/workshop/submissions";
import {
	actorOf,
	commentBody,
	commentsQuery,
	idParam,
	optionalActor,
	reasonBody,
	submissionBody,
	submissionEditBody,
	submissionListQuery,
	viewQuery,
} from "./schemas";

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
		describe({ status: 201, summary: "Submit to the workshop" }),
		requireUser,
		rateLimit({ key: "workshop.submit", max: 10, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", submissionBody),
		async (c) =>
			c.json(await createSubmission(actorOf(c), c.req.valid("json")), 201)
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
	.patch(
		"/:id",
		requireUser,
		rateLimit({ key: "workshop.edit", max: 30, windowMs: 3_600_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", submissionEditBody),
		async (c) => {
			const { changelog, ...input } = c.req.valid("json");
			return c.json(
				await updateSubmission(
					actorOf(c),
					c.req.valid("param").id,
					input,
					changelog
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
		"/:id/accept",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await acceptSubmission(actorOf(c), c.req.valid("param").id))
	)
	.get(
		"/:id/comments",
		validate("param", idParam),
		validate("query", commentsQuery),
		async (c) =>
			c.json(
				await listSubmissionComments(
					c.req.valid("param").id,
					optionalActor(c),
					c.req.valid("query")
				)
			)
	)
	.post(
		"/:id/comments",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "workshop.comment", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", commentBody),
		async (c) =>
			c.json(
				await addSubmissionComment(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").message
				),
				201
			)
	);
