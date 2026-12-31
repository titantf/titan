// Work package: Battle of Titan.TF (#108). Mounted at /api/tournaments.
// Types, limits and the tie rule are @hype/contracts/tournaments; the work is
// in services/tournaments. Players never enter by hand: the `tournaments` job
// enters whoever plays during the first round.
//
//   GET    /                  the one that runs, the next, the last  anyone
//   GET    /:id               one, with the viewer's round           anyone
//   GET    /:id/places        its final placements, by page          anyone
//   GET    /admin             every tournament, drafts too           admin
//   POST   /admin             set one up as a draft                  admin
//   PUT    /admin/:id         change one that is not over            admin
//   DELETE /admin/:id         delete a draft                         admin
//   POST   /admin/:id/start   put it on the calendar                 admin
//   POST   /admin/:id/cancel  stop it, with a reason                 admin
import { staffReasonSchema } from "@hype/contracts/admin";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { TOURNAMENT_ERROR_CODES as CODES } from "@hype/contracts/tournaments";
import {
	staffTournamentSchema,
	staffTournamentsSchema,
	tournamentHubSchema,
	tournamentInputSchema,
	tournamentPageQuerySchema,
	tournamentParamSchema,
	tournamentPlacesSchema,
	tournamentRemovedSchema,
	tournamentSchema,
} from "@hype/contracts/tournaments-schemas";
import { type Context, Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import {
	cancelTournament,
	createTournament,
	deleteTournament,
	startTournament,
	updateTournament,
} from "../services/tournaments/staff";
import {
	staffTournament,
	staffTournaments,
	tournamentDetail,
	tournamentHub,
	tournamentPlaces,
} from "../services/tournaments/views";
import { itemActor } from "./inventory/staff-items-write";

const tags = ["tournaments"];

/** Per-account limit, by name, for the route tests. */
export const TOURNAMENT_RATE_LIMITS = {
	staff: {
		key: "tournaments.staff",
		max: 60,
		store: "memory",
		windowMs: 60_000,
	},
} as const;

const staffLimit = rateLimit(TOURNAMENT_RATE_LIMITS.staff);

const invalid = { code: "INVALID_BODY", status: 400 };
const notFound = { code: CODES.notFound, status: 404 };
const notNow = { code: CODES.notNow, status: 409 };
const overlap = { code: CODES.overlap, status: 409 };
const passed = { code: CODES.started, status: 409 };

/** The answer holds the viewer's own round, so no shared cache keeps it. */
const viewerOf = (c: Context<AppEnv>): string | null => {
	c.header("Cache-Control", "private, no-store");
	return c.get("user")?.id ?? null;
};

const staffRoutes = new Hono<AppEnv>()
	// Not "/": in game "/admin" would pass as the public "/:id".
	.get(
		"/list",
		describe({
			description:
				"Newest first, drafts and cancelled ones too, with what the form needs to change one or to run it again.",
			response: staffTournamentsSchema,
			summary: "Every tournament for staff",
			tags,
		}),
		requireRole("admin"),
		validate("query", tournamentPageQuerySchema),
		async (c) => c.json(await staffTournaments(c.req.valid("query").page))
	)
	.post(
		"/",
		describe({
			description:
				"A draft: players see nothing of it and nothing runs until it is started. The cut-off of the last round is always one.",
			errors: [invalid],
			response: staffTournamentSchema,
			status: 201,
			summary: "Set up a tournament as a draft",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("json", tournamentInputSchema),
		async (c) => {
			const id = await createTournament(itemActor(c), c.req.valid("json"));
			return c.json(await staffTournament(id), 201);
		}
	)
	.put(
		"/:id",
		describe({
			description:
				"Rounds that opened stay as they are stored, whatever the body has for them. The rewards can change until the tournament ends. With `version` a tournament that somebody changed since is left alone.",
			errors: [
				invalid,
				notFound,
				notNow,
				overlap,
				passed,
				{ code: CODES.roundOpened, status: 409 },
				{ code: "CONFLICT", status: 409 },
			],
			response: staffTournamentSchema,
			summary: "Change a tournament that is not over",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("param", tournamentParamSchema),
		validate("json", tournamentInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await updateTournament(itemActor(c), id, c.req.valid("json"));
			return c.json(await staffTournament(id));
		}
	)
	.post(
		"/:id/start",
		describe({
			description:
				"Players see the date from now on, and the first round opens by itself. Its start must be in the future, and no other tournament may be on in the same time.",
			errors: [notFound, notNow, overlap, passed],
			response: staffTournamentSchema,
			summary: "Put a draft on the calendar",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("param", tournamentParamSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await startTournament(staffActorOf(c), id);
			return c.json(await staffTournament(id));
		}
	)
	.post(
		"/:id/cancel",
		describe({
			description:
				"The round that is open closes now. There is no winner and no reward, and players who were still in it are told.",
			errors: [invalid, notFound, notNow],
			response: staffTournamentSchema,
			summary: "Cancel a tournament, with a reason",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("param", tournamentParamSchema),
		validate("json", staffReasonSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			await cancelTournament(staffActorOf(c), id, c.req.valid("json").reason);
			return c.json(await staffTournament(id));
		}
	)
	.delete(
		"/:id",
		describe({
			errors: [notFound, notNow],
			response: tournamentRemovedSchema,
			summary: "Delete a draft",
			tags,
		}),
		requireRole("admin"),
		staffLimit,
		idempotent(),
		validate("param", tournamentParamSchema),
		async (c) => {
			await deleteTournament(staffActorOf(c), c.req.valid("param").id);
			return c.json({ removed: true as const });
		}
	);

export const tournamentRoutes = new Hono<AppEnv>()
	// Before "/:id", which would read "admin" as an id.
	.route("/admin", staffRoutes)
	.get(
		"/",
		describe({
			description:
				"`current` runs now, `next` has a date, `last` is the newest finished one. Each has the viewer's own round and place in `me`.",
			response: tournamentHubSchema,
			summary: "The tournament that runs, the next one and the last results",
			tags,
		}),
		validate("query", noQuerySchema),
		async (c) => c.json(await tournamentHub(viewerOf(c)))
	)
	.get(
		"/:id",
		describe({
			errors: [notFound],
			response: tournamentSchema,
			summary: "One tournament with its rounds and rewards",
			tags,
		}),
		validate("param", tournamentParamSchema),
		async (c) =>
			c.json(await tournamentDetail(c.req.valid("param").id, viewerOf(c)))
	)
	.get(
		"/:id/places",
		describe({
			description:
				"Everyone who has a final place, best first. While the tournament runs these are the players who are out.",
			errors: [notFound],
			response: tournamentPlacesSchema,
			summary: "The final placements of a tournament",
			tags,
		}),
		validate("param", tournamentParamSchema),
		validate("query", tournamentPageQuerySchema),
		async (c) =>
			c.json(
				await tournamentPlaces(
					c.req.valid("param").id,
					c.req.valid("query").page,
					viewerOf(c)
				)
			)
	);
