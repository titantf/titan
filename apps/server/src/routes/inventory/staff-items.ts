// Staff Items manager and Item Editor: the read routes, mounted with the
// write routes (./staff-items-write.ts) under /api/inventory/admin by
// ../inventory.ts. Reading is for admins and up; who may change what is
// decided per field by the services (services/inventory/staff-items).
import { pageResult } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireRole, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	getStaffItem,
	listStaffItems,
	staffItemsMeta,
} from "../../services/inventory/staff-items/queries";
import { listItemSubmissions } from "../../services/inventory/staff-items/submission";
import { idParam } from "../admin/shared";
import {
	detailSchema,
	listQuery,
	metaSchema,
	pageSchema,
	submissionListSchema,
	submissionsQuery,
} from "./staff-items-schemas";
import { staffItemWriteRoutes } from "./staff-items-write";

const TAGS = ["inventory"];

/** Reads are cheap but not free (counts over the inventory): 240 a minute. */
const readLimit = rateLimit({
	key: "inventory.staff-items.read",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

export const staffItemRoutes = new Hono<AppEnv>()
	/**
	 * GET /admin/items?q&type&quality&slot&state&kind&sort&page&limit (admin):
	 * every store item, with the count per quality for the filter chips and
	 * the four totals of the page header. `owned` is counted live from an
	 * index for the rows of the page; the "owned" order uses totals that are
	 * at most 5 minutes old.
	 */
	.get(
		"/items",
		describe({
			response: pageSchema,
			summary: "Store items for staff: list, filters, counts (admin)",
			tags: TAGS,
		}),
		requireRole("admin"),
		readLimit,
		validate("query", listQuery),
		async (c) => {
			const query = c.req.valid("query");
			const { counts, items, stats, total } = await listStaffItems({
				...query,
				q: query.q || undefined,
				quality: query.quality || undefined,
				type: query.type || undefined,
			});
			return c.json({ ...pageResult(items, total, query), counts, stats });
		}
	)
	/** GET /admin/items/meta (admin): the lists behind the editor's inputs. */
	.get(
		"/items/meta",
		describe({
			response: metaSchema,
			summary: "Item editor lists: types, slots, known functions (admin)",
			tags: TAGS,
		}),
		requireRole("admin"),
		(c) => c.json(staffItemsMeta())
	)
	/**
	 * GET /admin/items/submissions?q (root): pending and accepted workshop item
	 * submissions, newest first, for "Create from a workshop submission".
	 */
	.get(
		"/items/submissions",
		describe({
			response: submissionListSchema,
			summary: "Workshop item submissions that can become an item (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		readLimit,
		validate("query", submissionsQuery),
		async (c) =>
			c.json({
				items: await listItemSubmissions(c.req.valid("query").q || undefined),
			})
	)
	/**
	 * GET /admin/items/:id (admin): the definition, the facts staff need
	 * before touching it (copies, listings, where it is a reward) and its
	 * history, newest first.
	 */
	.get(
		"/items/:id",
		describe({
			errors: [{ code: "ITEM_NOT_FOUND", status: 404 }],
			response: detailSchema,
			summary: "One store item with its facts and history (admin)",
			tags: TAGS,
		}),
		requireRole("admin"),
		readLimit,
		validate("param", idParam),
		async (c) => c.json(await getStaffItem(c.req.valid("param").id))
	)
	.route("/", staffItemWriteRoutes);
