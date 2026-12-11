// Game domain router: store — owned by the store domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /catalog?since=&page=&limit=   shop catalog pages (ETag/304); `since` = delta after a rev
//   GET /catalog/items/:itemRef        one item with its description (inspect panel)
import { createHash } from "node:crypto";

import { CatalogQuery, ItemRef } from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import {
	catalogItemDetail,
	catalogPage,
} from "../../../services/game/store/catalog";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";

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
	);
