// Work package: flair (profile cosmetics: hat, frame, backdrop, nameplate,
// effect, banner, name style). Mounted at /api/flair by ./index.ts. What others wear
// is public on every player reference (services/flair/ref.ts); these routes
// are the player's own.
//
//   GET /mine                       user  catalogue, owned, equipped, credits, progress
//   PUT /equip { kind, itemId }     user  wear an owned item (null takes it off)
//   PUT /equip-set { itemIds, on }  user  wear a whole set, or take it off
//   /designs                        user  a Titan+ member's own themes (./flair-designs.ts)
//   /pieces                         user  their own nameplates, frames, name styles (./flair-pieces.ts)
//   POST /:itemId/buy               user  buy a shop item with credits (Idempotency-Key)
import {
	flairBuyResultSchema,
	flairEquipResultSchema,
	flairEquipSchema,
	flairEquipSetSchema,
	flairItemIdSchema,
	flairMineSchema,
} from "@hype/contracts/flair";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { buyFlair } from "../services/flair/buy";
import { equipFlair, equipFlairSet, getMyFlair } from "../services/flair/flair";
import { itemiseFlairUnlocks } from "../services/inventory/site-unlocks";
import { requestKey } from "./commerce/common";
import { flairDesignRoutes } from "./flair-designs";
import { flairPieceRoutes } from "./flair-pieces";

// Opening the Loadout reads a few indexed documents and can write earned
// items, so it is limited like equip (Security review, 30 Nov 2026).
const mineLimit = rateLimit({
	key: "flair.mine",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const equipLimit = rateLimit({
	key: "flair.equip",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const buyLimit = rateLimit({
	key: "flair.buy",
	max: 30,
	windowMs: 60_000,
});

export const flairRoutes = new Hono<AppEnv>()
	.route("/designs", flairDesignRoutes)
	.route("/pieces", flairPieceRoutes)
	/** GET /api/flair/mine → { items, owned, equipped }. */
	.get(
		"/mine",
		describe({
			response: flairMineSchema,
			summary: "Flair catalogue with the items you own and wear",
			tags: ["flair"],
		}),
		requireUser,
		mineLimit,
		async (c) => c.json(await getMyFlair(currentProfile(c).steamId))
	)
	/** PUT /api/flair/equip { kind, itemId | null } → { equipped }. */
	.put(
		"/equip",
		describe({
			errors: [
				{ code: "FLAIR_NOT_FOUND", status: 404 },
				{ code: "FLAIR_WRONG_KIND", status: 400 },
				{ code: "FLAIR_NOT_OWNED", status: 403 },
			],
			response: flairEquipResultSchema,
			summary: "Wear a flair item you own, or take one off",
			tags: ["flair"],
		}),
		requireUser,
		equipLimit,
		validate("json", flairEquipSchema),
		async (c) => {
			const { itemId, kind } = c.req.valid("json");
			return c.json(await equipFlair(currentProfile(c).steamId, kind, itemId));
		}
	)
	/** PUT /api/flair/equip-set { itemIds, on } → { equipped }. */
	.put(
		"/equip-set",
		describe({
			errors: [
				{ code: "FLAIR_NOT_FOUND", status: 404 },
				{ code: "FLAIR_WRONG_KIND", status: 400 },
				{ code: "FLAIR_NOT_OWNED", status: 403 },
			],
			response: flairEquipResultSchema,
			summary: "Wear a whole set of flair you own, or take it off",
			tags: ["flair"],
		}),
		requireUser,
		equipLimit,
		validate("json", flairEquipSetSchema),
		async (c) => {
			const { itemIds, on } = c.req.valid("json");
			return c.json(
				await equipFlairSet(currentProfile(c).steamId, itemIds, on)
			);
		}
	)
	/** POST /api/flair/:itemId/buy → spend the shop price in credits and own the item. */
	.post(
		"/:itemId/buy",
		describe({
			errors: [
				{ code: "FLAIR_NOT_FOUND", status: 404 },
				{ code: "FLAIR_NOT_FOR_SALE", status: 400 },
				{ code: "FLAIR_ALREADY_OWNED", status: 409 },
				{ code: "PLUS_REQUIRED", status: 403 },
				{ code: "SALE_ENDED", status: 409 },
				{ code: "SALE_NOT_STARTED", status: 409 },
				{ code: "SOLD_OUT", status: 409 },
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
				{ code: "IDEMPOTENCY_KEY_REQUIRED", status: 400 },
			],
			response: flairBuyResultSchema,
			summary: "Buy a flair item from the shop with credits",
			tags: ["flair"],
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("param", z.object({ itemId: flairItemIdSchema })),
		async (c) => {
			const { steamId } = currentProfile(c);
			const { itemId } = c.req.valid("param");
			const bought = await buyFlair(steamId, itemId, requestKey(c));
			// Into the inventory at once; the itemise job retries a failure.
			await itemiseFlairUnlocks(steamId).catch(() => 0);
			return c.json(bought);
		}
	);
