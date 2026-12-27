// GET /api/admin/search?q= (mod+, #1126): the staff console's one search.
// Players, tickets, reports, issues and ban reviews for every staff member; orders, items and servers for admins;
// invoices for the owner role (services/admin/search.ts checks each group).
import {
	ADMIN_SEARCH_KINDS,
	ADMIN_SEARCH_MAX,
	ADMIN_SEARCH_MIN,
	recordNumberOf,
} from "@hype/contracts/admin-search";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { adminSearch } from "../../services/admin/search";
import { withSearchSlot } from "../../services/core/text-search";

const hitSchema = z.object({
	href: z
		.string()
		.describe("Staff page it opens, with #anchor where it has one"),
	id: z.string(),
	image: z.string().optional(),
	steamId: z.string().optional(),
	sub: z.string().optional(),
	title: z.string(),
});

export const adminSearchResultSchema = z.object({
	groups: z
		.array(
			z.object({
				items: z.array(hitSchema),
				kind: z.enum(ADMIN_SEARCH_KINDS),
				title: z.string(),
			})
		)
		.describe("Groups with results, only those the viewer's role may open"),
	q: z.string(),
});

const searchQuery = z.object({
	q: z.string().trim().max(ADMIN_SEARCH_MAX).default(""),
});

export const adminSearchRoutes = new Hono<AppEnv>().get(
	"/search",
	describe({
		response: adminSearchResultSchema,
		summary:
			"Search the staff console (players, orders, items, servers, tickets, reports, issues)",
		tags: ["admin"],
	}),
	requireRole("mod"),
	rateLimit({
		by: "user",
		key: "admin.search",
		max: 120,
		store: "memory",
		windowMs: 60_000,
	}),
	validate("query", searchQuery),
	async (c) => {
		const { q } = c.req.valid("query");
		if (q.length < ADMIN_SEARCH_MIN && recordNumberOf(q) === null) {
			return c.json({ groups: [], q });
		}
		const me = currentUser(c);
		return c.json(await withSearchSlot(() => adminSearch(q, me.role)));
	}
);
