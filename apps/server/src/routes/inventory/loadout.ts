// Loadout (loadout.php, load_inventory_items_for_loadout.php, equip_item.php,
// random_item.php, unequip_item.php, unequip_all.php). Every mutation sets
// state (PUT/PATCH/DELETE), so retries are naturally idempotent.
//
// The Title slot (77) is the title the player wears (#945): a change of it,
// a cleared preset or another active preset re-sends the game tag at once.
//
// Weapons (#1349) are picked per class slot from the player's kept MvM
// weapons (services/inventory/loadout-weapons.ts); clearing a preset takes
// its weapon picks away too.
import { hasRole } from "@hype/auth";
import type { OwnedWearablesResponse } from "@hype/contracts/inventory";
import {
	loadoutLayerSchema,
	loadoutPresetSchema,
	presetNameOf,
	setServerPresetBodySchema,
	setServerPresetResponseSchema,
} from "@hype/contracts/loadout-presets";
import { petsShownTo } from "@hype/contracts/pets";
import { TITLE_SLOT_ID } from "@hype/contracts/player-titles";
import {
	setWeaponBodySchema,
	setWeaponResponseSchema,
	weaponClassTypeSchema,
	weaponLoadoutSchema,
	weaponSlotSchema,
} from "@hype/contracts/weapon-loadout";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	currentUser,
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { fillRandomSlotsFromWebsite } from "../../services/game/items/rolls";
import {
	equipFromWebsite,
	randomizeAndRoll,
	unequipFromWebsite,
} from "../../services/game/items/web-picks";
import {
	getLoadout,
	getLoadoutSlot,
	loadoutOptions,
	type Owner,
	setActivePreset,
} from "../../services/inventory";
import { takeOffEverywhere } from "../../services/inventory/loadout";
import { ownedWearables } from "../../services/inventory/loadout-owned";
import {
	serverPresetsOf,
	setServerPreset,
} from "../../services/inventory/loadout-servers";
import {
	getWeaponLoadout,
	setWeapon,
} from "../../services/inventory/loadout-weapons";
import { clearLayer } from "../../services/inventory/presets/edit";
import { readPresets } from "../../services/inventory/presets/list";
import { refreshGameTitles } from "../../services/titles/game-tag";
import { idParam, loadoutLimit, me, slotParams } from "./shared";

/** Re-send the player's game tag after a possible change of the worn title. */
const titleChanged = (owner: Owner) => refreshGameTitles([owner.steamId]);

const slotId = z.number().int().min(0);

const ownedWearablesSchema: z.ZodType<OwnedWearablesResponse> = z.object({
	activePreset: loadoutPresetSchema,
	items: z.array(
		z.object({
			id: z.string(),
			itemId: z.string(),
			slots: z.array(slotId),
			worn: z.array(
				z.object({
					label: z.string(),
					preset: loadoutPresetSchema,
					slot: slotId,
				})
			),
		})
	),
	presets: z.array(z.object({ id: loadoutPresetSchema, name: z.string() })),
});

/** A path parameter as the number it must be. */
const weaponParams = z.object({
	classType: z.coerce.number().pipe(weaponClassTypeSchema),
	preset: loadoutPresetSchema,
	slot: z.coerce.number().pipe(weaponSlotSchema),
});

export const loadoutRoutes = new Hono<AppEnv>()
	/** loadout.php */
	.get("/loadout", requireUser, async (c) => {
		const profile = currentProfile(c);
		const activePreset = profile.gameSettings?.loadoutPreset ?? 0;
		const loadout = await getLoadout(profile.userId, {
			active: activePreset,
			pets: petsShownTo(hasRole(currentUser(c).role, "mod")),
		});
		const serverPresets = serverPresetsOf(profile);
		return c.json({
			activePreset,
			...loadout,
			...(serverPresets ? { serverPresets } : {}),
		});
	})

	/** load_inventory_items_for_loadout.php */
	.get(
		"/loadout/options",
		requireUser,
		validate("query", z.object({ category: z.string().min(1).max(64) })),
		async (c) => {
			const profile = currentProfile(c);
			const items = await loadoutOptions(
				profile.userId,
				c.req.valid("query").category
			);
			return c.json({ items });
		}
	)

	/** The shop's Equip buttons (#1498). */
	.get(
		"/loadout/owned",
		describe({
			response: ownedWearablesSchema,
			summary: "Your items that can be equipped, and the slots they are in",
		}),
		requireUser,
		async (c) => {
			const profile = currentProfile(c);
			const [items, { presets }] = await Promise.all([
				ownedWearables(profile.userId),
				readPresets(profile.userId),
			]);
			const body: OwnedWearablesResponse = {
				activePreset: profile.gameSettings?.loadoutPreset ?? 0,
				items,
				presets: presets.map((one) => ({
					id: one.id,
					name: presetNameOf(one),
				})),
			};
			return c.json(body);
		}
	)

	.get(
		"/loadout/weapons",
		describe({
			response: weaponLoadoutSchema,
			summary: "Your kept MvM weapons and every preset's weapon picks",
			tags: ["inventory"],
		}),
		requireUser,
		async (c) => c.json(await getWeaponLoadout(currentProfile(c).userId))
	)

	.put(
		"/loadout/:preset/weapons/:classType/:slot",
		describe({
			description:
				"Pick one of your kept MvM weapons for a class slot of a preset, or send null to use your own TF2 weapon there again.",
			errors: [
				{ code: "WRONG_SLOT", status: 400 },
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "PRESET_NOT_FOUND", status: 404 },
				{ code: "ITEM_WRAPPED", status: 409 },
			],
			response: setWeaponResponseSchema,
			summary: "Set the weapon of a class slot",
			tags: ["inventory"],
		}),
		requireUser,
		loadoutLimit,
		validate("param", weaponParams),
		validate("json", setWeaponBodySchema),
		async (c) => {
			const { classType, preset, slot } = c.req.valid("param");
			const { inventoryId } = c.req.valid("json");
			return c.json(
				await setWeapon(me(c), preset, classType, slot, inventoryId)
			);
		}
	)

	/** loadout.php POST loadout_preset */
	.patch(
		"/loadout/active",
		requireUser,
		loadoutLimit,
		validate("json", z.object({ preset: loadoutPresetSchema })),
		async (c) => {
			const owner = me(c);
			const res = await setActivePreset(owner, c.req.valid("json").preset);
			// Its random slots may have no roll yet (#4286).
			await fillRandomSlotsFromWebsite(owner);
			await titleChanged(owner);
			return c.json(res);
		}
	)

	/** The preset of one server (#169); before `/loadout/:preset/:slot`, which would take its path. */
	.put(
		"/loadout/servers/:serverId",
		describe({
			description:
				"Tie one of your loadout presets to a game server, or send null to use your current preset there again. The preset counts when you join, and at once when you are on that server.",
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "PRESET_NOT_FOUND", status: 404 },
			],
			response: setServerPresetResponseSchema,
			summary: "Set your loadout preset for a server",
			tags: ["inventory"],
		}),
		requireUser,
		loadoutLimit,
		validate("param", z.object({ serverId: objectId })),
		validate("json", setServerPresetBodySchema),
		async (c) => {
			const owner = me(c);
			const { serverId } = c.req.valid("param");
			const { preset } = c.req.valid("json");
			const saved = await setServerPreset(owner, serverId, preset);
			await fillRandomSlotsFromWebsite(owner);
			await titleChanged(owner);
			return c.json(saved);
		}
	)

	/** One item off in every preset; before `/loadout/:preset/:slot`, which would take its path. */
	.delete(
		"/loadout/items/:id",
		describe({
			description:
				"Take one of your items off in every loadout preset and class at once. An item that is worn nowhere stays as it is.",
			errors: [{ code: "ITEM_NOT_FOUND", status: 404 }],
			response: z.object({
				/** How many slots it was in. */
				cleared: z.number().int().min(0),
			}),
			summary: "Unequip an item everywhere",
			tags: ["inventory"],
		}),
		requireUser,
		loadoutLimit,
		validate("param", idParam),
		async (c) => {
			const owner = me(c);
			const res = await takeOffEverywhere(owner, c.req.valid("param").id);
			await titleChanged(owner);
			return c.json(res);
		}
	)

	/** equip_item.php ({ inventoryId }) / random_item.php ({ random: true }) */
	.put(
		"/loadout/:preset/:slot",
		requireUser,
		loadoutLimit,
		validate("param", slotParams),
		validate(
			"json",
			z.union([
				z.object({ inventoryId: objectId }),
				z.object({ random: z.literal(true) }),
			])
		),
		async (c) => {
			const owner = me(c);
			const { preset, slot } = c.req.valid("param");
			const body = c.req.valid("json");
			if ("inventoryId" in body) {
				const equipped = await equipFromWebsite(
					owner,
					body.inventoryId,
					preset,
					slot
				);
				if (slot !== TITLE_SLOT_ID) {
					return c.json({ slot: equipped });
				}
				await titleChanged(owner);
				const { titleSize } = equipped.item;
				return c.json({
					slot: {
						...equipped,
						copyId: body.inventoryId,
						...(titleSize ? { titleSize } : {}),
					},
				});
			}
			// Rolled at once (and the game told), not only on the next connect.
			await randomizeAndRoll(owner, preset, slot);
			return c.json({ slot: await getLoadoutSlot(owner.userId, preset, slot) });
		}
	)

	/** unequip_item.php */
	.delete(
		"/loadout/:preset/:slot",
		requireUser,
		loadoutLimit,
		validate("param", slotParams),
		async (c) => {
			const owner = me(c);
			const { preset, slot } = c.req.valid("param");
			const res = await unequipFromWebsite(owner, preset, slot);
			if (slot === TITLE_SLOT_ID) {
				await titleChanged(owner);
			}
			return c.json({ slot: res });
		}
	)

	/** unequip_all.php: a preset with its classes, or one class of it. `undoId` takes it back. */
	.delete(
		"/loadout/:preset",
		requireUser,
		loadoutLimit,
		validate("param", z.object({ preset: loadoutLayerSchema })),
		async (c) => {
			const owner = me(c);
			const res = await clearLayer(owner, c.req.valid("param").preset);
			await titleChanged(owner);
			return c.json(res);
		}
	);
