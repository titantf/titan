// /api/me/news: what is new since the signed-in player last looked, for every
// counter on the site in one request (#1559). Shapes are @hype/contracts/whats-new.
//
//   GET  /        every section with something new or to claim   signed in
//   PUT  /seen    body { section, at }: seen, on every device     signed in
//   PUT  /shown   body { section, shown }: counter on or off      signed in
//
// Every route acts on the session's own account: no route takes a user id.

import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { NEWS_LIMITS as LIMITS, type News } from "@hype/contracts/whats-new";
import {
	newsSchema,
	newsSeenSchema,
	newsShownSchema,
} from "@hype/contracts/whats-new-schema";
import { Hono } from "hono";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { markSeen, readNews, showSection } from "../../services/whats-new/news";

const MINUTE_MS = 60_000;
const tags = ["me"];

/** The per-account limits, by name, for the route tests. */
export const NEWS_RATE_LIMITS = {
	read: {
		key: "me.news.read",
		max: LIMITS.readsPerMinute,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	write: {
		key: "me.news.write",
		max: LIMITS.writesPerMinute,
		store: "memory",
		windowMs: MINUTE_MS,
	},
} as const;

const writeLimit = rateLimit(NEWS_RATE_LIMITS.write);

export const newsRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description: `Every section with something new since you last looked, or something to claim. A new account starts at zero, and only the last ${LIMITS.days} days count. Up to ${LIMITS.ids} ids per section, newest first; count is the full number.`,
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: newsSchema,
			summary: "What is new for you",
			tags,
		}),
		requireUser,
		rateLimit(NEWS_RATE_LIMITS.read),
		validate("query", noQuerySchema),
		async (c) => {
			const body: News = await readNews(currentUser(c));
			return c.json(body);
		}
	)
	.put(
		"/seen",
		describe({
			description:
				"You saw a section as it was at the time its news carried (at). Clears its counter on every device; answers what is still new.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: newsSchema,
			summary: "Mark a section as seen",
			tags,
		}),
		requireUser,
		writeLimit,
		idempotent({ required: false }),
		validate("json", newsSeenSchema),
		async (c) => {
			const user = currentUser(c);
			const { at, section } = c.req.valid("json");
			await markSeen(user.id, section, new Date(at));
			const body: News = await readNews(user);
			return c.json(body);
		}
	)
	.put(
		"/shown",
		describe({
			description:
				"Turns the counter of one section on or off, on every device. Answers what is new.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: newsSchema,
			summary: "Turn a section's counter on or off",
			tags,
		}),
		requireUser,
		writeLimit,
		idempotent({ required: false }),
		validate("json", newsShownSchema),
		async (c) => {
			const user = currentUser(c);
			const { section, shown } = c.req.valid("json");
			await showSection(user.id, section, shown);
			const body: News = await readNews(user);
			return c.json(body);
		}
	);
