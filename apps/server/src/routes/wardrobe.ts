// Work package: wardrobe (avatar cosmetics bought with credits, priced in
// hours of play). Mounted at /api/wardrobe by ./index.ts. Every route is
// behind the `wardrobe` feature flag (404 while it is off).
//
//   GET  /                   catalogue; + owned ids and goal when signed in
//   POST /:itemId/unlock     user  spend the price in credits, own the item
//   PUT  /goal { itemId }    user  pin the item you are saving for (null clears)
import {
	wardrobeGoalSchema,
	wardrobeItemIdSchema,
	wardrobeResponseSchema,
	wardrobeUnlockResultSchema,
} from "@hype/contracts/wardrobe";
import { Hono } from "hono";
import { z } from "zod";

import { requireFlag } from "../lib/flags";
import type { AppEnv } from "../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import {
	getWardrobe,
	setGoal,
	unlockItem,
} from "../services/wardrobe/wardrobe";
import { requestKey } from "./commerce/common";

const unlockLimit = rateLimit({
	key: "wardrobe.unlock",
	max: 30,
	windowMs: 60_000,
});
const goalLimit = rateLimit({
	key: "wardrobe.goal",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

export const wardrobeRoutes = new Hono<AppEnv>()
	.use(requireFlag("wardrobe"))
	/** GET /api/wardrobe → { items, creditCentsPerHour, owned, goal } (owned null when signed out). */
	.get(
		"/",
		describe({
			response: wardrobeResponseSchema,
			summary: "Wardrobe catalogue, with owned items and goal when signed in",
			tags: ["wardrobe"],
		}),
		async (c) => c.json(await getWardrobe(c.get("user")?.id ?? null))
	)
	/** PUT /api/wardrobe/goal { itemId | null } → { itemId }. */
	.put(
		"/goal",
		describe({
			errors: [{ code: "ITEM_NOT_FOUND", status: 404 }],
			response: wardrobeGoalSchema,
			summary: "Pin the wardrobe item you are saving for (null clears it)",
			tags: ["wardrobe"],
		}),
		requireUser,
		goalLimit,
		validate("json", wardrobeGoalSchema),
		async (c) =>
			c.json(await setGoal(currentUser(c).id, c.req.valid("json").itemId))
	)
	/** POST /api/wardrobe/:itemId/unlock → spend the price in credits and own the item. */
	.post(
		"/:itemId/unlock",
		describe({
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "ALREADY_OWNED", status: 409 },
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
		async (c) =>
			c.json(
				await unlockItem(
					currentUser(c).id,
					c.req.valid("param").itemId,
					requestKey(c)
				)
			)
	);
