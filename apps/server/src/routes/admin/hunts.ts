// The Hunt (#387) for staff. Mounted at /api/admin by ../admin.ts; players
// read it at /api/hunt. Every change is in the staff log
// (services/hunt/admin.ts).
//
//   GET   /hunts                 admin  every hunt, and the prizes to choose from
//   GET   /hunts/cards           admin  which cards go back into play, and when
//   PUT   /hunts/settings        admin  what the hunts do by themselves
//   POST  /hunts                 admin  write a hunt; nobody sees it yet
//   PATCH /hunts/:number         admin  change it before it starts
//   POST  /hunts/:number/start   admin  start it; needs an Iconic prize
//   POST  /hunts/:number/cancel  admin  end it without a winner
import {
	huntCreateSchema,
	huntEditSchema,
	huntNumberParamSchema,
	staffHuntCardsSchema,
	staffHuntsSchema,
} from "@hype/contracts/hunt";
import { huntSettingsSaveSchema } from "@hype/contracts/hunt-run";
import { Hono } from "hono";

import { type AppEnv, rateLimit, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	cancelHunt,
	createHunt,
	editHunt,
	staffHunts,
	startHunt,
} from "../../services/hunt/admin";
import { saveHuntSettings } from "../../services/hunt/settings";
import { previewReturns } from "../../services/hunt/take-back";
import { actorOf } from "./shared";

const writeLimit = rateLimit({
	key: "admin.hunts.write",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

const BAD_PRIZE = { code: "BAD_REQUEST", status: 400 } as const;
const CHANGED_MEANWHILE = { code: "CHANGED_MEANWHILE", status: 409 } as const;
const CONFLICT = { code: "CONFLICT", status: 409 } as const;
const NOT_FOUND = { code: "NOT_FOUND", status: 404 } as const;

export const huntsAdminRoutes = new Hono<AppEnv>()
	.get(
		"/hunts",
		describe({
			response: staffHuntsSchema,
			summary: "Every hunt, and the Iconic items that can be a prize",
		}),
		requireRole("admin"),
		async (c) => c.json(await staffHunts())
	)
	.get(
		"/hunts/cards",
		describe({
			response: staffHuntCardsSchema,
			summary: "The found cards of the running hunt, and when each goes back",
		}),
		requireRole("admin"),
		async (c) => c.json(await previewReturns())
	)
	.put(
		"/hunts/settings",
		describe({
			errors: [BAD_PRIZE, CONFLICT, CHANGED_MEANWHILE],
			response: staffHuntsSchema,
			summary: "Set what the hunts do by themselves",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("json", huntSettingsSaveSchema),
		async (c) => {
			await saveHuntSettings(actorOf(c), c.req.valid("json"));
			return c.json(await staffHunts());
		}
	)
	.post(
		"/hunts",
		describe({
			errors: [BAD_PRIZE, CONFLICT],
			response: staffHuntsSchema,
			summary: "Write a hunt that starts later",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("json", huntCreateSchema),
		async (c) => c.json(await createHunt(actorOf(c), c.req.valid("json")))
	)
	.patch(
		"/hunts/:number",
		describe({
			errors: [BAD_PRIZE, NOT_FOUND, CONFLICT],
			response: staffHuntsSchema,
			summary: "Change a hunt before it starts",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", huntNumberParamSchema),
		validate("json", huntEditSchema),
		async (c) =>
			c.json(
				await editHunt(
					actorOf(c),
					c.req.valid("param").number,
					c.req.valid("json")
				)
			)
	)
	.post(
		"/hunts/:number/start",
		describe({
			errors: [BAD_PRIZE, NOT_FOUND, CONFLICT],
			response: staffHuntsSchema,
			summary: "Start a hunt",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", huntNumberParamSchema),
		async (c) =>
			c.json(await startHunt(actorOf(c), c.req.valid("param").number))
	)
	.post(
		"/hunts/:number/cancel",
		describe({
			errors: [NOT_FOUND, CONFLICT],
			response: staffHuntsSchema,
			summary: "End a hunt without a winner",
		}),
		requireRole("admin"),
		writeLimit,
		idempotent(),
		validate("param", huntNumberParamSchema),
		async (c) =>
			c.json(await cancelHunt(actorOf(c), c.req.valid("param").number))
	);
