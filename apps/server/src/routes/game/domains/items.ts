// Game domain router: items — owned by the items domain (docs/game/ARCHITECTURE.md
// §15.2). Mounted by ../index.ts at /api/game/v1 behind the Bearer server-token
// middleware (`c.get("gameServer")`).
//
//   GET /players/:id/inventory                 ?q&type&rarity&kind&itemId&preset&page&limit
//                                              grouped backpack page (private visibility)
//   GET /players/:id/inventory/:inventoryId    one owned row + item definition (private)
//   GET /items/:itemRef                        public item definition (`/preview <id>`)
//   GET /item-categories                       the item types with their names, backpack
//                                              commands and loadout slots (#234)
//   GET /players/:id/weapons                   the custom weapons of the active preset
//                                              (#1349), each with its wear (private)
//   GET /players/:id/pets                      the pets and pet foods of the player, the
//                                              worn pet first (#1608, private)
//   GET /players/:id/pets/trips                the pet expeditions of the player and the
//                                              maps that are open (#6995, private)
//   GET /players/:id/pets/trips/team           ?place&hours: their pets for one of them,
//                                              with what each adds to the chance (private)
//   GET /players/:id/loadout/presets           the loadout presets of the player in their
//                                              order, with their names (#2024, private)
//   POST /paint                                {steamId, itemId, canId, spec?}: paint a
//                                              paintable item with a Paint Can (#1357)
//   POST /style                                {steamId, itemId, style, on}: turn a style
//                                              of an owned item on or off (#1678)
//
// Private reads follow the snapshot rule (§7.1): the player must have an open
// session on the calling server (or one that ended < 10 min ago). So does the
// paint, which also needs the `value` capability (it uses up a can), and the
// style, which does not (it is free and can be undone).
import { paintLine } from "@hype/contracts/item-paint";
import { presetNameOf } from "@hype/contracts/loadout-presets";
import {
	EXPEDITION_HOURS,
	EXPEDITION_PLACE_KEYS,
} from "@hype/contracts/pets/expeditions";
import {
	type GameWeapons,
	gameWeaponsSchema,
} from "@hype/contracts/weapon-loadout";
import {
	InventoryItemRef,
	InventoryQuery,
	ItemCategoriesResponse,
	ItemPaintBody,
	ItemPaintResponse,
	ItemStyleBody,
	ItemStyleResponse,
	LoadoutPresetListSchema,
	ObjectIdString,
	PlayerPetsResponse,
	PlayerTripsResponse,
	SteamId64,
	TripTeamQuery,
	TripTeamResponse,
} from "@hype/game-contract";
import { Hono } from "hono";
import { z } from "zod";

import { notFound, validate } from "../../../lib/http";
import { describe } from "../../../lib/route-meta";
import { ITEM_CATEGORY_LIST } from "../../../services/game/items/categories";
import {
	inventoryDetail,
	inventoryPage,
	itemDefinition,
} from "../../../services/game/items/reads";
import {
	gameTrips,
	gameTripTeam,
} from "../../../services/game/items/trip-views";
import { setItemStyle } from "../../../services/inventory/item-styles";
import {
	gameWeapons,
	repairedWeapons,
} from "../../../services/inventory/loadout-weapons";
import { applyPaint } from "../../../services/inventory/paint";
import { gamePets } from "../../../services/inventory/pets/list";
import { readPresets } from "../../../services/inventory/presets/list";
import { styleRows } from "../../../services/inventory/style-view";
import { refreshGameTitles } from "../../../services/titles/game-tag";
import { type GameEnv, perServerLimit, requireCapability } from "../auth";
import { privatePlayer } from "../private-reads";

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
				"The kept MvM weapons picked in the player's active loadout preset, at most one per class slot; a slot that is not listed uses the player's own TF2 weapon. `durability` and `maxDurability` are 0 for a weapon that never wears (a Legend's). `scale` is the size to draw it at. `tier`, `rarity` and `robot` are from the drop (#1656); `robot` is null for a weapon kept before that. `repairs` is how often a kit repaired it (#1658): send it back with its wear. `wear` has the durability of every weapon of the player that was repaired, picked or not. Read it again when the `loadout` section changes. The player must be on the calling server.",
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
				wear: await repairedWeapons(player.userId),
				weapons: await gameWeapons(player.userId, player.preset),
			};
			return c.json(body);
		}
	)
	.get(
		"/players/:steamId64/pets",
		describe({
			description:
				"The pets of the player for the !pet menu, the worn one first, then the highest level, at most 100, and how many of each pet food they have. Wrapped presents are left out. Read it again after a meal, a new name or another pet. The player must be on the calling server.",
			response: PlayerPetsResponse,
			summary: "Pets and pet foods of a player",
			tags: ["game"],
		}),
		perServerLimit("game.pets", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			return c.json(await gamePets(player.userId, player.preset));
		}
	)
	.get(
		"/players/:steamId64/pets/trips",
		describe({
			description:
				'The pet expeditions of the player for the !pets trip menu: the trips that are out or can be collected, the last collected one for "the same team again", how many more they can send, and the maps that are open now. What a trip found is not here before it is collected. The player must be on the calling server.',
			response: PlayerTripsResponse,
			summary: "Pet expeditions of a player",
			tags: ["game"],
		}),
		perServerLimit("game.pets.trips", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			return c.json(await gameTrips(player.userId));
		}
	)
	.get(
		"/players/:steamId64/pets/trips/team",
		describe({
			description:
				"The pets of the player for an expedition of `hours` to the map `place`, at most 100: what each adds to the chance, and why one can't go. The chance of a team is the sum, kept between `minChance` and `maxChance`. 404 for a map or a length that does not exist. The player must be on the calling server.",
			response: TripTeamResponse,
			summary: "Pets of a player for one expedition",
			tags: ["game"],
		}),
		perServerLimit("game.pets.trips", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		validate("query", TripTeamQuery),
		async (c) => {
			const asked = c.req.valid("query");
			const hours = EXPEDITION_HOURS.find((one) => one === asked.hours);
			const place = EXPEDITION_PLACE_KEYS.find((key) => key === asked.place);
			if (!(hours && place)) {
				throw notFound();
			}
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			return c.json(await gameTripTeam(player.userId, { hours, place }));
		}
	)
	.get(
		"/players/:steamId64/loadout/presets",
		describe({
			description:
				"The loadout presets of the player for the !preset menu, in their own order and with the names the website shows. `active` is the one in use on the calling server. What is in a preset is not here: the game gets the preset in use in the `loadout` section. The player must be on the calling server.",
			response: LoadoutPresetListSchema,
			summary: "Loadout presets of a player",
			tags: ["game"],
		}),
		perServerLimit("game.loadout.presets", 600),
		validate("param", z.object({ steamId64: SteamId64 })),
		async (c) => {
			const player = await privatePlayer(c, c.req.valid("param").steamId64);
			const { presets } = await readPresets(player.userId);
			return c.json({
				active: player.preset,
				presets: presets.map((one) => ({
					id: one.id,
					name: presetNameOf(one),
				})),
			});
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
	.get(
		"/item-categories",
		describe({
			description:
				"Every item type as the in-game menus list it: `type` is the stored type (the `type` filter of the backpack), `name` and `label` what players read for one item and for the list, `commands` the chat commands that open the backpack on it, `slots` the loadout slots it is worn in. The same list as the website's shop categories, so a new item type needs no plugin update. It only changes with a release: keep it for hours.",
			response: ItemCategoriesResponse,
			summary: "Item types for the in-game menus",
			tags: ["game"],
		}),
		perServerLimit("game.items.categories", 600),
		(c) => c.json(ITEM_CATEGORY_LIST)
	)
	.post(
		"/paint",
		describe({
			description:
				"Paints one of the player's name tags, titles, trails or backblings (`itemId`) with one of their Paint Cans (`canId`), which is used up; the paint replaces any paint the item had. The Custom Paint Can needs `spec`. The player must be on the calling server. `line` is the item's new \"Paint Color: ...\" line; errors answer { error: { code, message } }.",
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "NOT_A_PAINT_CAN", status: 400 },
				{ code: "INVALID_PAINT", status: 400 },
				{ code: "NOT_PAINTABLE", status: 409 },
				{ code: "ITEM_WRAPPED", status: 409 },
			],
			response: ItemPaintResponse,
			summary: "Paint a name tag, title, trail or backbling with a Paint Can",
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
	)
	.post(
		"/style",
		describe({
			description:
				"Turns one style of an item the player owns (`itemId`) on or off, for free: `level` shows their real level after its name, `still` stops the moving colours of a title, `quiet` hides the effect of an Unusual title. The player must be on the calling server. `styles` lists every style the item offers, as set now; errors answer { error: { code, message } }.",
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "NOT_OFFERED", status: 409 },
				{ code: "ITEM_WRAPPED", status: 409 },
				{ code: "ITEM_GONE", status: 409 },
			],
			response: ItemStyleResponse,
			summary: "Turn a style of an item on or off",
			tags: ["game"],
		}),
		perServerLimit("game.items.style", 120),
		validate("json", ItemStyleBody),
		async (c) => {
			const { itemId, on, steamId, style } = c.req.valid("json");
			const player = await privatePlayer(c, steamId);
			const done = await setItemStyle({
				itemId,
				on,
				steamId,
				style,
				userId: player.userId,
			});
			if (done.title) {
				await refreshGameTitles([steamId]);
			}
			return c.json(
				ItemStyleResponse.parse({
					itemId: done.itemId,
					message: done.message,
					name: done.name,
					styles: styleRows(done.styles),
				})
			);
		}
	);
