// Pages in a text (#1757; services/social/page-mentions): the live cards of
// the pages a list of posts names, in one request, and the search of the
// pickers. Both depend on who asks, so neither is kept by a browser or proxy.
import { isAdult } from "@hype/contracts/age";
import {
	pageCardsQuerySchema,
	pageCardsResponseSchema,
	pageSearchQuerySchema,
	pageSearchResponseSchema,
	readPageKeys,
} from "@hype/contracts/page-mention-schemas";
import { Hono } from "hono";

import { ageChecksOn } from "../../lib/age-checks";
import { ageBracketOf } from "../../lib/age-gate";
import { type AppEnv, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { withSearchSlot } from "../../services/core/text-search";
import {
	type PageViewer,
	pageCards,
	searchPages,
} from "../../services/social/page-mentions";

const viewerOf = (user: AppEnv["Variables"]["user"]): PageViewer => ({
	adult: !ageChecksOn() || isAdult(ageBracketOf(user)),
	userId: user?.id ?? null,
});

export const pageMentionRoutes = new Hono<AppEnv>()
	.get(
		"/page-cards",
		describe({
			description:
				"The pages of the site the texts on screen mention (a giveaway, a guild, a server), each as this reader may see it. `closed`: 18+ and the reader has not confirmed it; `gone`: deleted, private or never there.",
			response: pageCardsResponseSchema,
			summary: "Cards of the pages posts mention",
			tags: ["social"],
		}),
		rateLimit({
			key: "social.page-cards",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", pageCardsQuerySchema),
		async (c) => {
			const pages = readPageKeys(c.req.valid("query").pages);
			c.header("Cache-Control", "private, no-store");
			return c.json({ cards: await pageCards(pages, viewerOf(c.get("user"))) });
		}
	)
	.get(
		"/mention-search",
		describe({
			description:
				"Pages to mention by name, grouped by kind. 18+ kinds are left out for a reader who has not confirmed it.",
			response: pageSearchResponseSchema,
			summary: "Find a page to mention",
			tags: ["social"],
		}),
		rateLimit({
			key: "social.mention-search",
			// The pickers ask while somebody types.
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", pageSearchQuerySchema),
		async (c) => {
			const { kind, q } = c.req.valid("query");
			c.header("Cache-Control", "private, no-store");
			return c.json({
				groups: await withSearchSlot(() =>
					searchPages(q, kind ?? null, viewerOf(c.get("user")))
				),
			});
		}
	);
