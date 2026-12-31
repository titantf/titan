// Work package: art contests (#404). Mounted at /api/contests. Types, limits
// and codes are @hype/contracts/art-contests; the work is in
// services/contests.
//
//   GET    /                          every contest                 anyone
//   GET    /:id                       one, with the viewer's part   anyone
//   GET    /:id/entries               its entries, by page          anyone
//   PUT    /:id/entry                 send in or replace a picture  signed in, not banned
//   DELETE /:id/entry                 take it back                  signed in, not banned
//   PUT    /:id/vote                  vote, or move the vote        signed in, not banned
//   DELETE /:id/vote                  take the vote back            signed in, not banned
//   POST   /admin                     set one up                    mod
//   PUT    /admin/:id                 change one                    mod
//   DELETE /admin/:id                 delete one nobody entered     mod
//   POST   /admin/entries/:id/remove  take an entry out             mod
//   POST   /admin/:id/confirm         confirm the winner, use it    admin
import { staffReasonSchema } from "@hype/contracts/admin";
import { CONTEST_ERROR_CODES as CODES } from "@hype/contracts/art-contests";
import {
	contestDetailSchema,
	contestEntriesPageSchema,
	contestEntryBodySchema,
	contestEntryRefSchema,
	contestInputSchema,
	contestPageQuerySchema,
	contestParamSchema,
	contestRemovedSchema,
	contestsPageSchema,
	contestVoteResultSchema,
	myContestEntrySchema,
} from "@hype/contracts/art-contests-schemas";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { type Context, Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import { confirmWinner } from "../services/contests/confirm";
import {
	enterContest,
	takeVoteBack,
	voteFor,
	withdrawEntry,
} from "../services/contests/play";
import {
	createContest,
	deleteContest,
	removeEntry,
	updateContest,
} from "../services/contests/staff";
import {
	contestDetail,
	contestEntries,
	listContests,
} from "../services/contests/views";
import { assertNotBanned } from "./chat/context";
import { itemActor } from "./inventory/staff-items-write";

const tags = ["contests"];
const MINUTE_MS = 60_000;

/** Per-account limits, by name, for the route tests. */
export const CONTEST_RATE_LIMITS = {
	entry: {
		key: "contests.entry",
		max: 20,
		store: "mongo",
		windowMs: 10 * MINUTE_MS,
	},
	staff: {
		key: "contests.staff",
		max: 60,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	vote: {
		key: "contests.vote",
		max: 30,
		store: "mongo",
		windowMs: MINUTE_MS,
	},
} as const;

const invalid = { code: "VALIDATION_ERROR", status: 400 } as const;
const notFound = { code: CODES.notFound, status: 404 } as const;
const entryGone = { code: CODES.entryNotFound, status: 404 } as const;
const entryLimit = rateLimit(CONTEST_RATE_LIMITS.entry);
const voteLimit = rateLimit(CONTEST_RATE_LIMITS.vote);
const staffLimit = rateLimit(CONTEST_RATE_LIMITS.staff);

/** Answers name the viewer's own entry and vote: never a shared cache. */
function viewerOf(c: Context<AppEnv>): string | null {
	c.header("Cache-Control", "private, no-store");
	return c.get("user")?.id ?? null;
}

const staffRoutes = new Hono<AppEnv>()
	.post(
		"/",
		describe({
			description:
				"Submissions close the moment voting starts. The contest is shown to everyone at once, as upcoming until its first date.",
			errors: [invalid],
			response: contestDetailSchema,
			status: 201,
			summary: "Set up an art contest",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("json", contestInputSchema),
		async (c) => {
			const id = await createContest(staffActorOf(c), c.req.valid("json"));
			return c.json(await contestDetail(id, currentUser(c).id), 201);
		}
	)
	.post(
		"/entries/:id/remove",
		describe({
			description:
				"The player is told why. The entry's votes go with it, and a confirmed winner stops being one. What its art became (the banner, the shop item) stays until staff change that.",
			errors: [invalid, entryGone],
			response: contestRemovedSchema,
			summary: "Take an entry out of its contest, with a reason",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", contestParamSchema),
		validate("json", staffReasonSchema),
		async (c) => {
			const { reason } = c.req.valid("json");
			await removeEntry(staffActorOf(c), c.req.valid("param").id, reason);
			return c.json({ removed: true as const });
		}
	)
	.put(
		"/:id",
		describe({
			description:
				"Once voting has started only its end and the texts can change. The type is fixed as soon as somebody entered. A finished contest stays as it is. With `version` a contest that somebody changed since is left alone.",
			errors: [
				invalid,
				notFound,
				{ code: CODES.hasEntries, status: 409 },
				{ code: CODES.over, status: 409 },
				{ code: CODES.votingStarted, status: 409 },
				{ code: "CONFLICT", status: 409 },
			],
			response: contestDetailSchema,
			summary: "Change an art contest that is not finished",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", contestParamSchema),
		validate("json", contestInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await updateContest(staffActorOf(c), id, c.req.valid("json"));
			return c.json(await contestDetail(id, currentUser(c).id));
		}
	)
	.delete(
		"/:id",
		describe({
			errors: [invalid, notFound, { code: CODES.hasEntries, status: 409 }],
			response: contestRemovedSchema,
			summary: "Delete an art contest nobody entered",
			tags,
		}),
		requireRole("mod"),
		staffLimit,
		idempotent(),
		validate("param", contestParamSchema),
		async (c) => {
			await deleteContest(staffActorOf(c), c.req.valid("param").id);
			return c.json({ removed: true as const });
		}
	)
	.post(
		"/:id/confirm",
		describe({
			description:
				"The winner is the entry with the most votes; of a tie, the one sent in first. entryId is the one staff looked at. A banner becomes the home page alert, in place of the one there. An avatar frame becomes a shop item, and the winner gets a copy.",
			errors: [
				invalid,
				{ code: CODES.ownEntry, status: 403 },
				notFound,
				entryGone,
				{ code: CODES.confirmed, status: 409 },
				{ code: CODES.entryPicture, status: 409 },
				{ code: CODES.leaderChanged, status: 409 },
				{ code: CODES.noEntries, status: 409 },
				{ code: CODES.notFinished, status: 409 },
			],
			response: contestDetailSchema,
			summary: "Confirm the winner and use the art on the site",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("param", contestParamSchema),
		validate("json", contestEntryRefSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await confirmWinner(itemActor(c), id, c.req.valid("json").entryId);
			return c.json(await contestDetail(id, currentUser(c).id));
		}
	);

export const contestRoutes = new Hono<AppEnv>()
	.route("/admin", staffRoutes)
	.get(
		"/",
		describe({
			errors: [invalid],
			response: contestsPageSchema,
			summary: "The art contests, the one that ends last first",
			tags,
		}),
		validate("query", contestPageQuerySchema),
		async (c) => {
			const viewer = viewerOf(c);
			return c.json(await listContests(c.req.valid("query").page, viewer));
		}
	)
	.get(
		"/:id",
		describe({
			description:
				"The phase follows from the dates and the server's clock. winner is null until voting has ended.",
			errors: [invalid, notFound],
			response: contestDetailSchema,
			summary: "One art contest, with the viewer's own entry and vote",
			tags,
		}),
		validate("param", contestParamSchema),
		validate("query", noQuerySchema),
		async (c) => {
			const viewer = viewerOf(c);
			return c.json(await contestDetail(c.req.valid("param").id, viewer));
		}
	)
	.get(
		"/:id/entries",
		describe({
			description:
				"In the order they were sent in. Once voting has ended: most votes first, with the counts, which are null for everyone before that.",
			errors: [invalid, notFound],
			response: contestEntriesPageSchema,
			summary: "The entries of an art contest",
			tags,
		}),
		validate("param", contestParamSchema),
		validate("query", contestPageQuerySchema),
		async (c) => {
			const viewer = viewerOf(c);
			const { page } = c.req.valid("query");
			return c.json(
				await contestEntries(c.req.valid("param").id, page, viewer)
			);
		}
	)
	.put(
		"/:id/entry",
		describe({
			description:
				"uploadId is the id a picture upload answered (POST /api/media/uploads): the player's own, and a still one. One entry per player: sending another replaces it. A new picture counts as sent in now.",
			errors: [
				invalid,
				notFound,
				{ code: CODES.submissionsClosed, status: 409 },
				{ code: CODES.entryPicture, status: 422 },
			],
			response: myContestEntrySchema,
			summary: "Send in or replace the caller's entry",
			tags,
		}),
		requireUser,
		entryLimit,
		idempotent(),
		validate("param", contestParamSchema),
		validate("json", contestEntryBodySchema),
		async (c) => {
			assertNotBanned(c);
			return c.json(
				await enterContest(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json")
				)
			);
		}
	)
	.delete(
		"/:id/entry",
		describe({
			errors: [
				invalid,
				notFound,
				entryGone,
				{ code: CODES.submissionsClosed, status: 409 },
			],
			response: contestRemovedSchema,
			summary: "Take the caller's entry back while submissions are open",
			tags,
		}),
		requireUser,
		entryLimit,
		idempotent(),
		validate("param", contestParamSchema),
		async (c) => {
			assertNotBanned(c);
			await withdrawEntry(currentUser(c).id, c.req.valid("param").id);
			return c.json({ removed: true as const });
		}
	)
	.put(
		"/:id/vote",
		describe({
			description:
				"One vote per player. Voting for another entry moves the vote.",
			errors: [
				invalid,
				{ code: CODES.ownEntry, status: 403 },
				notFound,
				entryGone,
				{ code: CODES.votingClosed, status: 409 },
			],
			response: contestVoteResultSchema,
			summary: "Vote for an entry, or move the vote to it",
			tags,
		}),
		requireUser,
		voteLimit,
		idempotent(),
		validate("param", contestParamSchema),
		validate("json", contestEntryRefSchema),
		async (c) => {
			assertNotBanned(c);
			const { entryId } = c.req.valid("json");
			await voteFor(currentUser(c).id, c.req.valid("param").id, entryId);
			return c.json({ entryId });
		}
	)
	.delete(
		"/:id/vote",
		describe({
			errors: [invalid, notFound, { code: CODES.votingClosed, status: 409 }],
			response: contestVoteResultSchema,
			summary: "Take the caller's vote back while voting is open",
			tags,
		}),
		requireUser,
		voteLimit,
		idempotent(),
		validate("param", contestParamSchema),
		async (c) => {
			assertNotBanned(c);
			await takeVoteBack(currentUser(c).id, c.req.valid("param").id);
			return c.json({ entryId: null });
		}
	);
