// Game domain router: store — owned by the store domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /catalog?since=&page=&limit=&gems=1   shop catalog pages (ETag/304); `since` = delta after a rev
//   GET /catalog/items/:itemRef        one item with its description (inspect panel)
//   GET /catalog/chests/:itemRef/contents?page=&limit=   what a chest can give, with chances
//   GET /players/:steamId64/cart?gems=1   shopping cart, total and balance of a player present on the server
//   Without `gems=1` (older plugins) nothing priced in gems is sent (#233).
import { createHash } from "node:crypto";

import {
	CatalogQuery,
	ChestContentsPage,
	ChestContentsQuery,
	GameCart,
	ItemRef,
	SteamId64,
	StoreReadQuery,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { HttpError, notFound, validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import {
	presentOnServer,
	privateReadsAllowed,
} from "../../../services/game/core/presence";
import { cartForGame } from "../../../services/game/store/cart";
import {
	catalogItemDetail,
	catalogPage,
} from "../../../services/game/store/catalog";
import { chestContentsPage } from "../../../services/game/store/chest-contents";
import { type GameEnv, gameServer, perServerLimit } from "../auth";

const etagOf = (body: string) =>
	`W/"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`;

export const storeGameRoutes = new Hono<GameEnv>()
	.get(
		"/catalog",
		perServerLimit("game.store.catalog", 300),
		validate("query", CatalogQuery),
		async (c) => {
			const page = await catalogPage(c.req.valid("query"));
			const body = JSON.stringify(page);
			const etag = etagOf(body);
			c.header("ETag", etag);
			if (c.req.header("if-none-match") === etag) {
				return c.body(null, 304);
			}
			c.header("content-type", "application/json");
			return c.body(body);
		}
	)
	.get(
		"/catalog/items/:itemRef",
		perServerLimit("game.store.catalogItem", 300),
		validate("param", z.object({ itemRef: ItemRef })),
		async (c) => {
			const detail = await catalogItemDetail(c.req.valid("param").itemRef);
			if (!detail) {
				throw notFound("Item not found");
			}
			return c.json(detail);
		}
	)
	.get(
		"/catalog/chests/:itemRef/contents",
		describe({
			errors: [
				{ code: "NOT_A_CHEST", status: 400 },
				{ code: "ITEM_NOT_FOUND", status: 404 },
			],
			response: ChestContentsPage,
			summary: "What a chest can give, with rarity and chance (inspect panel)",
			tags: ["game"],
		}),
		perServerLimit("game.store.chestContents", 300),
		validate("param", z.object({ itemRef: ItemRef })),
		validate("query", ChestContentsQuery),
		async (c) =>
			c.json(
				await chestContentsPage(
					c.req.valid("param").itemRef,
					c.req.valid("query")
				)
			)
	)
	.get(
		"/players/:steamId64/cart",
		describe({
			errors: [
				{ code: "NOT_PRESENT", status: 403 },
				{ code: "FORBIDDEN_CAPABILITY", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: GameCart,
			summary: "Shopping cart, total and balance of a player on this server",
			tags: ["game"],
		}),
		perServerLimit("game.store.cart", 300),
		validate("param", z.object({ steamId64: SteamId64 })),
		validate("query", StoreReadQuery),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			const server = gameServer(c);
			if (!privateReadsAllowed(server)) {
				throw new HttpError(
					403,
					"FORBIDDEN_CAPABILITY",
					"This server may not read private player data."
				);
			}
			const present = await presentOnServer(
				server._id,
				[steamId64],
				new Date()
			);
			if (!present.has(steamId64)) {
				throw new HttpError(403, "NOT_PRESENT", "Player is not on this server");
			}
			const cart = await cartForGame(
				steamId64,
				c.req.valid("query").gems === "1"
			);
			if (!cart) {
				throw notFound("Unknown player");
			}
			return c.json(cart);
		}
	);
