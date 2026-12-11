// The caller's bookmarked trades. Mounted at /api/tf2/trading/bookmarks.
// Setting and clearing one is on the post (PUT /:id/bookmark, post-routes.ts).
//
//   GET  /         the caller's bookmarks, newest first, each with its post
//   GET  /ids      every bookmarked post id (to mark trades in any list)
//   POST /import   take over the bookmarks a browser kept while signed out

import {
	bookmarkIdsSchema,
	bookmarkImportResultSchema,
	bookmarkImportSchema,
	bookmarkListSchema,
	bookmarkPageSchema,
} from "@hype/contracts/tf2-trading/bookmarks";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	bookmarkIds,
	importBookmarks,
	listBookmarks,
} from "../../services/tf2/trading/bookmarks/bookmark-service";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import { actorOf, bookmarkImportLimit, noQuery, readLimit } from "./shared";

export const bookmarkRoutes = new Hono<AppEnv>()
	// SECURITY PASS: every route here reads or writes the session user's own rows
	.use(requireUser)
	.get(
		"/",
		describe({
			response: bookmarkPageSchema,
			summary: "The caller's bookmarked trades, newest first",
		}),
		readLimit,
		validate("query", bookmarkListSchema),
		async (c) => c.json(await listBookmarks(actorOf(c), c.req.valid("query")))
	)
	.get(
		"/ids",
		describe({
			response: bookmarkIdsSchema,
			summary: "The id of every post the caller has bookmarked",
		}),
		readLimit,
		validate("query", noQuery),
		async (c) => c.json(await bookmarkIds(actorOf(c)))
	)
	.post(
		"/import",
		describe({
			errors: [{ code: "BOOKMARK_LIMIT", status: 409 }],
			response: bookmarkImportResultSchema,
			summary:
				"Take over bookmarks kept in the browser while signed out (unknown ids are skipped)",
		}),
		bookmarkImportLimit,
		idempotent(),
		validate("json", bookmarkImportSchema),
		async (c) =>
			c.json(
				await importBookmarks(
					actorOf(c),
					c.req.valid("json"),
					tradingDeps().now()
				)
			)
	);
