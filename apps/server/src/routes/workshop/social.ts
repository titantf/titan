// Votes and favourites on workshop submissions, and "my favourites".
//
//   PUT /api/workshop/submissions/:id/vote        { value: 1 | -1 | 0 }
//   PUT /api/workshop/submissions/:id/favourite   { favourited }
//   GET /api/workshop/favourites/submissions?page
//   GET /api/workshop/favourites/collections?page
//
// Both PUTs carry the explicit target state, so a retry or a double click
// never flips it back. Neither pays anything.
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	listFavouriteCollections,
	listFavouriteSubmissions,
	setFavourite,
} from "../../services/workshop/favourites";
import { setSubmissionVote } from "../../services/workshop/submission-votes";
import { actorOf, idParam } from "./schemas";
import {
	collectionPageResponse,
	favouriteBody,
	favouriteResponse,
	pageQuery,
	submissionPageResponse,
	voteBody,
	voteResponse,
} from "./social-schemas";

export const submissionSocialRoutes = new Hono<AppEnv>()
	.put(
		"/:id/vote",
		describe({
			errors: [
				{ code: "OWN_SUBMISSION", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: voteResponse,
			summary: "Upvote, downvote or clear your vote on a submission",
		}),
		requireUser,
		rateLimit({ key: "workshop.vote", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", voteBody),
		async (c) =>
			c.json(
				await setSubmissionVote(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").value
				)
			)
	)
	.put(
		"/:id/favourite",
		describe({
			errors: [
				{ code: "FAVOURITES_LIMIT", status: 409 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: favouriteResponse,
			summary: "Add a submission to your favourites, or remove it",
		}),
		requireUser,
		rateLimit({ key: "workshop.favourite", max: 60, windowMs: 60_000 }),
		idempotent({ required: false }),
		validate("param", idParam),
		validate("json", favouriteBody),
		async (c) =>
			c.json(
				await setFavourite(
					actorOf(c),
					"submission",
					c.req.valid("param").id,
					c.req.valid("json").favourited
				)
			)
	);

export const favouriteRoutes = new Hono<AppEnv>()
	.get(
		"/submissions",
		describe({
			response: submissionPageResponse,
			summary: "My favourite submissions (newest first, 30 per page)",
		}),
		requireUser,
		validate("query", pageQuery),
		async (c) =>
			c.json(
				await listFavouriteSubmissions(actorOf(c), c.req.valid("query").page)
			)
	)
	.get(
		"/collections",
		describe({
			response: collectionPageResponse,
			summary: "My favourite collections (newest first, 24 per page)",
		}),
		requireUser,
		validate("query", pageQuery),
		async (c) =>
			c.json(
				await listFavouriteCollections(actorOf(c), c.req.valid("query").page)
			)
	);
