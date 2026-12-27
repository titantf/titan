// Work package: wardrobe (avatar cosmetics bought with credits).
// Mounted at /api/wardrobe by ./index.ts.
//
//   GET  /                   catalogue; + owned ids, what is worn when signed in
//   GET  /catalog            every item, TF2's own effects and poses too
//   POST /:itemId/unlock     user  spend the price in credits, own the item
//   PUT  /equip { kind, itemId }  user  wear an owned item (null takes it off)
import {
	wardrobeCatalogSchema,
	wardrobeEquipResultSchema,
	wardrobeEquipSchema,
	wardrobeItemIdSchema,
	wardrobeResponseSchema,
	wardrobeUnlockResultSchema,
} from "@hype/contracts/wardrobe";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { itemiseWardrobeUnlocks } from "../services/inventory/site-unlocks";
import { equipWardrobe } from "../services/wardrobe/equip";
import {
	getCatalog,
	getWardrobe,
	unlockItem,
} from "../services/wardrobe/wardrobe";
import { requestKey } from "./commerce/common";

const unlockLimit = rateLimit({
	key: "wardrobe.unlock",
	max: 30,
	windowMs: 60_000,
});
const equipLimit = rateLimit({
	key: "wardrobe.equip",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

export const wardrobeRoutes = new Hono<AppEnv>()
	/** GET /api/wardrobe → { items, equipped, owned } (owned null when signed out). */
	.get(
		"/",
		describe({
			response: wardrobeResponseSchema,
			summary: "Wardrobe catalogue, with what you own and wear when signed in",
			tags: ["wardrobe"],
		}),
		async (c) => c.json(await getWardrobe(c.get("user")?.id ?? null))
	)
	/** GET /api/wardrobe/catalog → { items }: the full list, the same for everyone. */
	.get(
		"/catalog",
		describe({
			response: wardrobeCatalogSchema,
			summary: "Every wardrobe item, with TF2's own Unusual effects and poses",
			tags: ["wardrobe"],
		}),
		async (c) => {
			cacheFor(c, 300);
			return c.json(await getCatalog());
		}
	)
	/** PUT /api/wardrobe/equip { kind, itemId | null } → { equipped }. */
	.put(
		"/equip",
		describe({
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "WRONG_KIND", status: 400 },
				{ code: "NOT_OWNED", status: 403 },
			],
			response: wardrobeEquipResultSchema,
			summary: "Wear a wardrobe item you own, or take one off",
			tags: ["wardrobe"],
		}),
		requireUser,
		equipLimit,
		validate("json", wardrobeEquipSchema),
		async (c) => {
			const { itemId, kind } = c.req.valid("json");
			return c.json(await equipWardrobe(currentUser(c).id, kind, itemId));
		}
	)
	/** POST /api/wardrobe/:itemId/unlock → spend the price in credits and own the item. */
	.post(
		"/:itemId/unlock",
		describe({
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "ALREADY_OWNED", status: 409 },
				{ code: "NOT_SOLD", status: 409 },
				{ code: "PLUS_REQUIRED", status: 403 },
				{ code: "SALE_ENDED", status: 409 },
				{ code: "SALE_NOT_STARTED", status: 409 },
				{ code: "SOLD_OUT", status: 409 },
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: wardrobeUnlockResultSchema,
			summary: "Unlock a wardrobe item with credits",
			tags: ["wardrobe"],
		}),
		requireUser,
		unlockLimit,
		idempotent(),
		validate("param", z.object({ itemId: wardrobeItemIdSchema })),
		async (c) => {
			const { id } = currentUser(c);
			const { itemId } = c.req.valid("param");
			const unlocked = await unlockItem(id, itemId, requestKey(c));
			// Into the inventory at once; the itemise job retries a failure.
			await itemiseWardrobeUnlocks(id).catch(() => 0);
			return c.json(unlocked);
		}
	);
