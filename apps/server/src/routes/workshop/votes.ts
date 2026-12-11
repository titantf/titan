// /api/workshop/votes — community votes (Voting Board).
//
//   GET    /                     board (featured / open / closed) ?search=
//   GET    /mine                 my votes (cursor)
//   GET    /tickets              my voting-ticket balance
//   POST   /                     create (costs 1 voting ticket)
//   GET    /:id[?view=0]         detail (+1 view unless view=0)
//   PATCH  /:id                  edit (owner / mod)
//   DELETE /:id                  soft delete {reason, all}
//   POST   /:id/ballots          vote {optionIds, ticket}
//   POST   /:id/close|accept     moderation
//   GET    /:id/comments         discussion (cursor, oldest first)
//   POST   /:id/comments
//
// Every mutation requires an Idempotency-Key.
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireRole, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	addVoteComment,
	listVoteComments,
} from "../../services/workshop/comments";
import { countVotingTickets } from "../../services/workshop/tickets";
import {
	getVoteDetail,
	listMyVotes,
	listVotes,
} from "../../services/workshop/vote-queries";
import {
	acceptVote,
	castVote,
	closeVote,
	createVote,
	deleteVote,
	updateVote,
} from "../../services/workshop/votes";
import {
	actorOf,
	ballotBody,
	commentBody,
	commentsQuery,
	deleteVoteBody,
	idParam,
	optionalActor,
	reasonBody,
	viewQuery,
	voteBody,
} from "./schemas";

export const voteRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({ summary: "Voting Board (featured, open and closed votes)" }),
		validate("query", z.object({ search: z.string().max(100).optional() })),
		async (c) =>
			c.json(await listVotes(optionalActor(c), c.req.valid("query").search))
	)
	.get(
		"/mine",
		describe({ summary: "My votes, newest first" }),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) => c.json(await listMyVotes(actorOf(c), c.req.valid("query")))
	)
	.get("/tickets", requireUser, async (c) =>
		c.json({ count: await countVotingTickets(actorOf(c).id) })
	)
	.post(
		"/",
		describe({
			description:
				"Spends one voting ticket. The Idempotency-Key is also stored on the vote (unique per user), so a retry never spends a second ticket.",
			status: 201,
			summary: "Create a vote",
		}),
		requireUser,
		rateLimit({ key: "workshop.vote.create", max: 10, windowMs: 3_600_000 }),
		idempotent(),
		validate("json", voteBody),
		async (c) => {
			const result = await createVote(
				actorOf(c),
				c.req.valid("json"),
				c.req.header(IDEMPOTENCY_HEADER)
			);
			return c.json(result, result.replayed ? 200 : 201);
		}
	)
	.get(
		"/:id",
		validate("param", idParam),
		validate("query", viewQuery),
		async (c) =>
			c.json(
				await getVoteDetail(c.req.valid("param").id, optionalActor(c), {
					countView: c.req.valid("query").view !== "0",
				})
			)
	)
	.patch(
		"/:id",
		requireUser,
		idempotent(),
		validate("param", idParam),
		validate("json", voteBody),
		async (c) =>
			c.json(
				await updateVote(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/:id",
		requireUser,
		idempotent(),
		validate("param", idParam),
		validate("json", deleteVoteBody),
		async (c) => {
			const { reason, all } = c.req.valid("json");
			return c.json(
				await deleteVote(actorOf(c), c.req.valid("param").id, reason, all)
			);
		}
	)
	.post(
		"/:id/ballots",
		describe({
			description:
				"A normal ballot (once per user) pays a random credit reward; a ticket ballot spends one voting ticket per option.",
			summary: "Cast a ballot",
		}),
		requireUser,
		rateLimit({ key: "workshop.vote.ballot", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", ballotBody),
		async (c) =>
			c.json(
				await castVote(actorOf(c), c.req.valid("param").id, c.req.valid("json"))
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
				await closeVote(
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
		async (c) => c.json(await acceptVote(actorOf(c), c.req.valid("param").id))
	)
	.get(
		"/:id/comments",
		validate("param", idParam),
		validate("query", commentsQuery),
		async (c) =>
			c.json(
				await listVoteComments(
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
		rateLimit({ key: "workshop.vote.comment", max: 5, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", commentBody),
		async (c) =>
			c.json(
				await addVoteComment(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json").message
				),
				201
			)
	);
