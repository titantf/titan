// Game domain router: items — owned by the items domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/inventory                 ?q&type&rarity&kind&itemId&preset&page&limit
//                                              grouped backpack page (private visibility)
//   GET /players/:id/inventory/:inventoryId    one owned row + item definition (private)
//   GET /items/:itemRef                        public item definition (`/preview <id>`)
//   GET /players/:id/weapons                   the custom weapons of the active preset
//                                              (#1349), each with its wear (private)
//   POST /paint                                {steamId, itemId, canId, spec?}: paint a
//                                              name tag or title with a Paint Can (#1357)
//
// Private reads follow the snapshot rule (§7.1): the player must have an open
// session on the calling server (or one that ended < 10 min ago). So does the
// paint, which also needs the `value` capability (it uses up a can).
import { paintLine } from "@hype/contracts/item-paint";
import {
	type GameWeapons,
	gameWeaponsSchema,
} from "@hype/contracts/weapon-loadout";
import {
	InventoryItemRef,
	InventoryQuery,
	ItemPaintBody,
	ItemPaintResponse,
	ObjectIdString,
	SteamId64,
} from "@hype/game-contract";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import type { ObjectId } from "../../../services/game/core/types";
import { activePreset } from "../../../services/game/items/common";
import {
	inventoryDetail,
	inventoryPage,
	itemDefinition,
	playerOf,
} from "../../../services/game/items/reads";
import { gameWeapons } from "../../../services/inventory/loadout-weapons";
import { applyPaint } from "../../../services/inventory/paint";
import { refreshGameTitles } from "../../../services/titles/game-tag";
import { type GameEnv, perServerLimit, requireCapability } from "../auth";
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
		"/players/:steamId64/weapons",
		describe({
			description:
				"The kept MvM weapons picked in the player's active loadout preset, at most one per class slot; a slot that is not listed uses the player's own TF2 weapon. `durability` and `maxDurability` are 0 for a weapon that never wears (a Legend's). `scale` is the size to draw it at. Read it again when the `loadout` section changes. The player must be on the calling server.",
			response: gameWeaponsSchema,
			summary: "Custom weapons of the active loadout preset",
			tags: ["game"],
		}),
		perServerLimit("game.weapons", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			const body: GameWeapons = {
				preset: player.preset,
				weapons: await gameWeapons(player.userId, player.preset),
			};
			return c.json(body);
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
	)
	.post(
		"/paint",
		describe({
			description:
				"Paints one of the player's name tags or titles (`itemId`) with one of their Paint Cans (`canId`), which is used up; the paint replaces any paint the item had. The Custom Paint Can needs `spec`. The player must be on the calling server. `line` is the item's new \"Paint Color: ...\" line; errors answer { error: { code, message } }.",
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "NOT_A_PAINT_CAN", status: 400 },
				{ code: "INVALID_PAINT", status: 400 },
				{ code: "NOT_PAINTABLE", status: 409 },
				{ code: "ITEM_WRAPPED", status: 409 },
			],
			response: ItemPaintResponse,
			summary: "Paint a name tag or title with a Paint Can",
			tags: ["game"],
		}),
		requireCapability("value"),
		perServerLimit("game.items.paint", 120),
		validate("json", ItemPaintBody),
		async (c) => {
			const { canId, itemId, spec, steamId } = c.req.valid("json");
			const player = await privatePlayer(c, steamId);
			const done = await applyPaint({
				canId,
				itemId,
				spec: spec ?? null,
				steamId,
				userId: player.userId,
			});
			if (done.title) {
				await refreshGameTitles([steamId]);
			}
			const paint = done.paint ?? { key: "", spec: "" };
			return c.json(
				ItemPaintResponse.parse({
					itemId: done.itemId,
					line: done.paint ? paintLine(done.paint) : "",
					message: done.message,
					paint: paint.key,
					spec: paint.spec,
				})
			);
		}
	);
