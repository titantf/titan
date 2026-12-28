// Collection book / checklist (load_collection.php,
// load_available_items_for_collection.php).
import {
	AUTO_SLOT_KEEP_MAX,
	AUTO_SLOT_NEVER,
	AUTO_SLOT_ORDERS,
} from "@hype/contracts/collection-auto-slot";
import { autoSlotPreviewSchema } from "@hype/contracts/collection-auto-slot-schemas";
import { takeOutResultSchema } from "@hype/contracts/inventory-schemas";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	notFound,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	availableForCollection,
	collectionBook,
	takeOutOfCollection,
} from "../../services/inventory";
import { autoSlotPreview } from "../../services/inventory/auto-slot";
import { idParam, itemActionLimit, me, visibleInventoryOwner } from "./shared";

/** "a,b" as a list; "" is an empty one, and without it there is none. */
const csv = <T extends z.ZodType<string, string>>(item: T) =>
	z
		.string()
		.max(1000)
		.transform((text) => text.split(",").filter(Boolean))
		.pipe(z.array(item).max(50));

const autoSlotQuery = z.object({
	moreThan: z.coerce.number().int().min(0).max(AUTO_SLOT_KEEP_MAX).default(1),
	// "none" switches every rule off; without it all of them hold.
	never: z
		.union([
			z.literal("none").transform(() => []),
			csv(z.enum(AUTO_SLOT_NEVER)),
		])
		.default([...AUTO_SLOT_NEVER]),
	order: z.enum(AUTO_SLOT_ORDERS).default("lowest"),
	qualities: csv(z.enum(ITEM_QUALITIES)).optional(),
	sections: csv(z.string().max(60)).optional(),
});

export const collectionRoutes = new Hono<AppEnv>()
	/** load_available_items_for_collection.php */
	.get(
		"/collection/available/:id",
		requireUser,
		validate("param", idParam),
		async (c) => {
			const profile = currentProfile(c);
			const items = await availableForCollection(
				profile.userId,
				c.req.valid("param").id
			);
			if (!items) {
				throw notFound("Item not found.");
			}
			return c.json({ items });
		}
	)

	/** What an Auto slot would slot (#1772). Changes nothing. */
	.get(
		"/collection/auto-slot/preview",
		describe({
			description:
				"The one copy of each item missing from the player's collection book that these choices would slot, with its level and marks and the XP it pays (0 when the item or the copy paid before). Sections that need no slotting are left out. `sections`, `qualities` and `never` are comma-separated; `never=none` switches the optional rules off. Copies in a trade, gift wrapped or broken are never offered.",
			response: autoSlotPreviewSchema,
			summary: "Preview an Auto slot",
		}),
		requireUser,
		rateLimit({ key: "inventory.auto-slot", max: 60, windowMs: 60_000 }),
		validate("query", autoSlotQuery),
		async (c) => {
			const {
				qualities = null,
				sections = null,
				...rest
			} = c.req.valid("query");
			return c.json(
				await autoSlotPreview(me(c), { ...rest, qualities, sections })
			);
		}
	)

	/** Take a slotted copy out of the book again (#1821). */
	.post(
		"/collection/:id/take-out",
		describe({
			description:
				"`id` is the `slotId` of an entry of the player's own book. The same copy goes back to the inventory with its number, level, effect, paint, name and history, and the place in the book is empty. XP and section rewards stay. Slotting the item again pays no XP.",
			errors: [
				{
					code: "NOT_IN_BOOK",
					description: "No such entry in the player's own book",
					status: 404,
				},
				{
					code: "NO_COPY_KEPT",
					description: "An old entry, whose copy was used up",
					status: 409,
				},
			],
			response: takeOutResultSchema,
			summary: "Take an item out of the collection book",
		}),
		requireUser,
		itemActionLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await takeOutOfCollection(me(c), c.req.valid("param").id))
	)

	/**
	 * load_collection.php — `view=book` (slotted) or `checklist` (owned).
	 * `counts=0` leaves out how many of each the player has and has ever had.
	 */
	.get(
		"/collection/:user",
		validate(
			"query",
			z.object({
				counts: z.enum(["0", "1"]).optional(),
				view: z.enum(["book", "checklist"]).default("book"),
			})
		),
		async (c) => {
			const { counts, view } = c.req.valid("query");
			// A private inventory hides the book with the checklist (#3638).
			const { owner, profile } = await visibleInventoryOwner(
				c,
				c.req.param("user"),
				"This collection does not exist."
			);
			const book = await collectionBook(profile.userId, view, owner.isOwner, {
				counts: counts !== "0",
				viewerId: c.get("user")?.id ?? null,
			});
			return c.json({ ...book, owner, view });
		}
	);
