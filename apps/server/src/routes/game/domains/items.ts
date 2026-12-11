// Game domain router: items — owned by the items domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/inventory                 ?q&type&rarity&kind&itemId&preset&page&limit
//                                              grouped backpack page (private visibility)
//   GET /players/:id/inventory/:inventoryId    one owned row + item definition (private)
//   GET /items/:itemRef                        public item definition (`/preview <id>`)
//
// Private reads follow the snapshot rule (§7.1): the player must have an open
// session on the calling server (or one that ended < 10 min ago).
import {
	InventoryItemRef,
	InventoryQuery,
	ObjectIdString,
	SteamId64,
} from "@hype/game-contract";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import type { ObjectId } from "../../../services/game/core/types";
import { activePreset } from "../../../services/game/items/common";
import {
	inventoryDetail,
	inventoryPage,
	itemDefinition,
	playerOf,
} from "../../../services/game/items/reads";
import type { GameEnv } from "../auth";
import { perServerLimit } from "../auth";
import { assertPrivateRead } from "../private-reads";

/** The player, when present on the calling server (private visibility). */
async function privatePlayer(c: Context<GameEnv>, steamId: string) {
	const player = await playerOf(steamId);
	if (!player?.userId) {
		throw notFound();
	}
	await assertPrivateRead(c, steamId);
	return {
		preset: activePreset(player),
		userId: player.userId as unknown as ObjectId,
	};
}

export const itemsGameRoutes = new Hono<GameEnv>()
	.get(
		"/players/:steamId64/inventory",
		perServerLimit("game.inventory", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		validate("query", InventoryQuery),
		async (c) => {
			const { steamId64 } = c.req.valid("param");
			const q = c.req.valid("query");
			const player = await privatePlayer(c, steamId64);
			return c.json(
				await inventoryPage(player.userId, q.preset ?? player.preset, q)
			);
		}
	)
	.get(
		"/players/:steamId64/inventory/:inventoryId",
		perServerLimit("game.inventory.item", 600),
		validate(
			"param",
			z.object({ inventoryId: ObjectIdString, steamId64: SteamId64 })
		),
		async (c) => {
			const { inventoryId, steamId64 } = c.req.valid("param");
			const player = await privatePlayer(c, steamId64);
			const detail = await inventoryDetail(
				player.userId,
				player.preset,
				inventoryId
			);
			if (!detail) {
				throw notFound();
			}
			return c.json(detail);
		}
	)
	.get(
		"/items/:itemRef",
		perServerLimit("game.items.def", 600),
		validate("param", z.object({ itemRef: InventoryItemRef })),
		async (c) => {
			const def = await itemDefinition(c.req.valid("param").itemRef);
			if (!def) {
				throw notFound();
			}
			return c.json(def);
		}
	);
