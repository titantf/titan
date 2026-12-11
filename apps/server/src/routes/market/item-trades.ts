// Work package: market. Listings that sell for items: the catalogue picker
// of the sell dialog, what a trade would take from the caller, and "Trade
// for it". Mounted by ./exchange.ts at /api/market.
import { itemsOf, marketItemSchema } from "@hype/contracts/market";
import type {
	TradeForListingResult,
	TradeOptions,
} from "@hype/contracts/market-exchange";
import {
	tradeForListingResultSchema,
	tradeForListingSchema,
	tradeOptionsSchema,
} from "@hype/contracts/market-exchange";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import type { Actor } from "../../services/market/common";
import { tradeOptions } from "../../services/market/item-trades";
import { tradeForListing } from "../../services/market/listing-trade";
import { searchWantable } from "../../services/market/want-catalog";

function actorOf(c: Context<AppEnv>): Actor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId ?? null,
		userId: user.id,
	};
}

const idParam = z.object({ id: objectId });

const tradeLimit = rateLimit({
	key: "market.listings.trade",
	max: 30,
	windowMs: 60_000,
});

export const marketItemTradeRoutes = new Hono<AppEnv>()
	.get(
		"/wantable",
		describe({
			response: itemsOf(marketItemSchema),
			summary:
				"Catalogue items a listing may ask for, by name (the sell dialog's picker)",
		}),
		requireUser,
		validate(
			"query",
			z.object({ search: z.string().trim().max(100).optional() })
		),
		async (c) =>
			c.json({ items: await searchWantable(c.req.valid("query").search) })
	)
	.get(
		"/listings/:id/trade",
		describe({
			response: tradeOptionsSchema,
			summary:
				"What trading for a listing would take from the caller (their copies, the default pick)",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => {
			const body: TradeOptions = await tradeOptions(
				currentUser(c).id,
				c.req.valid("param").id
			);
			return c.json(body);
		}
	)
	.post(
		"/listings/:id/trade",
		describe({
			errors: [
				{ code: "MISSING_ITEMS", status: 409 },
				{ code: "SOLD", status: 409 },
			],
			response: tradeForListingResultSchema,
			summary:
				"Trade for a listing that asks for items: the wanted copies go to the seller",
		}),
		requireUser,
		tradeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", tradeForListingSchema),
		async (c) => {
			const body: TradeForListingResult = await tradeForListing(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").give
			);
			return c.json(body);
		}
	);
