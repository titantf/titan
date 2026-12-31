// /api/workshop/votes — community votes (Voting Board).
//
//   GET    /                     board (featured / open / closed) ?search=&category=
//   GET    /mine                 my votes (cursor)
//   GET    /tickets              my voting-ticket balance
//   POST   /                     create (costs 1 voting ticket)
//   GET    /:id[?view=0]         detail (+1 view unless view=0)
//   PATCH  /:id                  edit (owner / mod)
//   DELETE /:id                  soft delete {reason, all}
//   POST   /:id/ballots          vote {optionIds, ticket}
//   POST   /:id/bets             bet Lucky Coins on an option (#397, ./vote-bets)
//   PUT    /:id/bets             staff turn the bets on or off
//   POST   /:id/close|accept     moderation
//
// Every mutation requires an Idempotency-Key.
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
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
	deleteVoteBody,
	idParam,
	optionalActor,
	reasonBody,
	viewQuery,
	voteBoardQuery,
	voteBody,
} from "./schemas";
import { voteBetRoutes } from "./vote-bets";

/** An edit also names the last edit its form was opened with, null for none. */
const voteEditBody = voteBody.and(
	z.object({
		editedAt: z.iso
			.datetime({ offset: true })
			.transform((at) => new Date(at))
			.nullable()
			.optional(),
	})
);

export const voteRoutes = new Hono<AppEnv>()
	.route("/", voteBetRoutes)
	.get(
		"/",
		describe({ summary: "Voting Board (featured, open and closed votes)" }),
		validate("query", voteBoardQuery),
		async (c) => {
			const { category, search } = c.req.valid("query");
			return c.json(await listVotes(optionalActor(c), search, category));
		}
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
		idempotent(),
		successLimit({ key: "workshop.vote.create", max: 10, windowMs: 3_600_000 }),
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
		validate("json", voteEditBody),
		async (c) => {
			const { editedAt, ...input } = c.req.valid("json");
			return c.json(
				await updateVote(actorOf(c), c.req.valid("param").id, input, editedAt)
			);
		}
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
	);
