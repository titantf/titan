// Quote of the day (titantf/titan#195) for staff. Mounted at /api/admin by
// ../admin.ts. Players read it in game (GET /api/game/v1/players/:id/today)
// and on /dailies (GET /api/progression/dailies).
//
//   GET    /daily-quotes      mod  every quote, by speaker
//   POST   /daily-quotes      mod  add one
//   PUT    /daily-quotes/:id  mod  edit one, switch it on or off
//   DELETE /daily-quotes/:id  mod  remove one for good
import {
	dailyQuoteChangeSchema,
	dailyQuoteInputSchema,
	staffDailyQuoteSchema,
	staffDailyQuotesSchema,
} from "@hype/contracts/daily-quotes";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireAccess,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createDailyQuote,
	listDailyQuotes,
	removeDailyQuote,
	updateDailyQuote,
} from "../../services/daily-quotes/daily-quotes";
import { actorOf, idParam } from "./shared";

const writeLimit = rateLimit({
	key: "admin.daily-quotes.write",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const notFoundError = { code: "NOT_FOUND", status: 404 } as const;
const conflictError = { code: "CONFLICT", status: 409 } as const;

export const dailyQuotesAdminRoutes = new Hono<AppEnv>()
	.get(
		"/daily-quotes",
		describe({
			response: staffDailyQuotesSchema,
			summary: "Every quote of the day, by speaker",
		}),
		requireAccess("dailyQuotes"),
		async (c) => c.json({ items: await listDailyQuotes() })
	)
	.post(
		"/daily-quotes",
		describe({
			errors: [conflictError],
			response: staffDailyQuoteSchema,
			status: 201,
			summary: "Add a quote of the day",
		}),
		requireAccess("dailyQuotes"),
		writeLimit,
		idempotent(),
		validate("json", dailyQuoteInputSchema),
		async (c) =>
			c.json(await createDailyQuote(actorOf(c), c.req.valid("json")), 201)
	)
	.put(
		"/daily-quotes/:id",
		describe({
			description:
				"Only what is sent changes. With `version` a quote that somebody changed since is left alone.",
			errors: [notFoundError, conflictError],
			response: staffDailyQuoteSchema,
			summary: "Change a quote of the day, or switch it on or off",
		}),
		requireAccess("dailyQuotes"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", dailyQuoteChangeSchema),
		async (c) =>
			c.json(
				await updateDailyQuote(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/daily-quotes/:id",
		describe({
			errors: [notFoundError],
			response: z.object({ ok: z.literal(true) }),
			summary: "Remove a quote of the day for good",
		}),
		requireAccess("dailyQuotes"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await removeDailyQuote(actorOf(c), c.req.valid("param").id);
			return c.json({ ok: true as const });
		}
	);
