// Search (legacy search.php navbar search, search_mentions.php, search_recipients.php).
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, validate } from "../../lib/http";
import { globalSearch, searchUsers } from "../../services/core/search";
import { withSearchSlot } from "../../services/core/text-search";
// Registers the Servers / Items / Activity / Forum sections.
import "../../services/core/search-providers";

export const searchRoutes = new Hono<AppEnv>()
	/** GET /api/core/search?q= (≥ 3 chars) → { sections: [{ key, title, items }] } */
	.get(
		"/",
		rateLimit({
			by: "ip",
			key: "core.search",
			max: 60,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", z.object({ q: z.string().max(64).default("") })),
		async (c) =>
			c.json({ sections: await globalSearch(c.req.valid("query").q) })
	)
	/**
	 * GET /api/core/search/users?q=&limit= — player autocomplete for @mentions
	 * and recipient pickers → { items: UserSearchHit[] }
	 */
	.get(
		"/users",
		rateLimit({
			by: "ip",
			key: "core.search-users",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate(
			"query",
			z.object({
				limit: z.coerce.number().int().min(1).max(10).default(5),
				q: z.string().max(64).default(""),
			})
		),
		async (c) => {
			const { q, limit } = c.req.valid("query");
			return c.json({
				items: await withSearchSlot(() => searchUsers(q, limit)),
			});
		}
	);
