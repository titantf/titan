// The signed-in trader's own TF2 backpack, for the post screen's backpack
// picker (the items a listing can offer). Mounted at
// /api/tf2/trading/backpack. The Steam account is the session's linked one;
// nobody can read another player's backpack here.
//
//   GET /[?refresh=true]   the caller's own backpack, tradable or not
//
// Every read may spend a call of the one Steam Web API key, so it takes from
// the Steam reads' own limits (routes/tf2-steam/limits.ts), and a forced
// refresh from their smaller refresh budget.

import {
	inventoryQuerySchema,
	inventorySchema,
} from "@hype/contracts/tf2-trading/items";
import { Hono } from "hono";

import { type AppEnv, requireUser, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { pricedBackpack } from "../../services/tf2/prices/item-prices";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import { refreshLimit, steamReadLimit } from "../tf2-steam/limits";
import { steamActorOf } from "./shared";

export const backpackRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		description:
			"The Steam account is the session's linked one. ?refresh=true asks Steam again unless the last read is under a minute old.",
		errors: [
			{ code: "STEAM_ACCOUNT_REQUIRED", status: 403 },
			{ code: "INVENTORY_PRIVATE", status: 409 },
			{ code: "STEAM_UNAVAILABLE", status: 502 },
			{ code: "STEAM_NOT_CONFIGURED", status: 503 },
			{ code: "STEAM_RATE_LIMITED", status: 503 },
		],
		response: inventorySchema,
		summary: "The caller's own TF2 backpack, read from Steam",
	}),
	requireUser,
	steamReadLimit,
	refreshLimit,
	validate("query", inventoryQuerySchema),
	async (c) => {
		// SECURITY PASS: the Steam id is the session's, never a request field
		const { steamId } = steamActorOf(c);
		const refresh = c.req.valid("query").refresh === true;
		const backpack = await tradingDeps().inventory(steamId, refresh);
		return c.json({
			...backpack,
			items: await pricedBackpack(backpack.items),
		});
	}
);
