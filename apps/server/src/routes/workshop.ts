// Work package: workshop — community workshop submissions + community votes.
// Mounted at /api/workshop by ./index.ts (pre-wired).
//
//   /votes/**          ./workshop/votes.ts
//   /submissions/**    ./workshop/submissions.ts (+ votes, favourites: ./workshop/social.ts)
//   /favourites/**     ./workshop/social.ts
//   /collections/**    ./workshop/collections.ts
//   /uploads/**        ./workshop/uploads.ts (Item Designer sounds)
//   GET    /filters    POST /filters    DELETE /filters/:id (mod)
//   POST   /preview    markdown → sanitized HTML (pure, no key needed)

import { WORKSHOP_FILTER_TYPES } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import {
	cacheFor,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { renderMarkdownWithTokens } from "../services/core/format";
import {
	addFilter,
	listFilters,
	removeFilter,
} from "../services/workshop/filters";
import { collectionRoutes } from "./workshop/collections";
import { idParam, text } from "./workshop/schemas";
import { favouriteRoutes, submissionSocialRoutes } from "./workshop/social";
import { submissionRoutes } from "./workshop/submissions";
import { uploadRoutes } from "./workshop/uploads";
import { voteRoutes } from "./workshop/votes";

export const workshopRoutes = new Hono<AppEnv>()
	.route("/votes", voteRoutes)
	.route("/submissions", submissionRoutes)
	.route("/submissions", submissionSocialRoutes) // PUT /:id/vote, /:id/favourite
	.route("/favourites", favouriteRoutes)
	.route("/collections", collectionRoutes)
	.route("/uploads", uploadRoutes) // Item Designer sounds
	.get("/filters", async (c) => {
		cacheFor(c, 60);
		return c.json(await listFilters());
	})
	.post(
		"/filters",
		describe({ status: 201 }),
		requireRole("mod"),
		idempotent(),
		validate(
			"json",
			z.object({
				name: text(64).pipe(z.string().min(1)),
				type: z.enum(WORKSHOP_FILTER_TYPES),
			})
		),
		async (c) => {
			const { type, name } = c.req.valid("json");
			return c.json(await addFilter(type, name), 201);
		}
	)
	.delete(
		"/filters/:id",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) => c.json(await removeFilter(c.req.valid("param").id))
	)
	.post(
		"/preview",
		requireUser,
		rateLimit({ key: "workshop.preview", max: 60, windowMs: 60_000 }),
		validate("json", z.object({ markdown: z.string().max(40_000) })),
		async (c) =>
			c.json({
				html: await renderMarkdownWithTokens(c.req.valid("json").markdown),
			})
	);
