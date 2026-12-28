// Search (legacy search.php navbar search, search_mentions.php, search_recipients.php).
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, rateLimit, validate } from "../../lib/http";
import { globalSearch, searchUsers } from "../../services/core/search";
import { withSearchSlot } from "../../services/core/text-search";
import { searchUsersFor } from "../../services/social/player-suggestions";
// Registers every other section.
import "../../services/core/search-providers";

export const searchRoutes = new Hono<AppEnv>()
	/** GET /api/core/search?q= (≥ 2 chars) → { sections: [{ key, title, items }] }, best match first */
	.get(
		"/",
		rateLimit({
			key: "core.search",
			// The site asks while somebody types.
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("query", z.object({ q: z.string().max(64).default("") })),
		async (c) =>
			c.json({
				sections: await globalSearch(
					c.req.valid("query").q,
					c.get("user")?.id ?? null
				),
			})
	)
	/**
	 * GET /api/core/search/users?q=&limit= — player autocomplete for @mentions
	 * and recipient pickers → { items: UserSearchHit[] }. Signed in (#1056):
	 * the viewer's contacts and online players first, each with `online`,
	 * `reason` and `at`; with no q, those suggestions alone.
	 */
	.get(
		"/users",
		rateLimit({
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
			const viewer = c.get("user");
			return c.json({
				items: await withSearchSlot(() =>
					viewer ? searchUsersFor(viewer.id, q, limit) : searchUsers(q, limit)
				),
			});
		}
	);
