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
import type { OwnedWearablesResponse } from "@hype/contracts/inventory";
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
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { randomizeAndRoll } from "../../services/game/items/rolls";
import {
	clearPreset,
	equipItem,
	getLoadout,
	getLoadoutSlot,
	LOADOUT_PRESETS,
	loadoutOptions,
	type Owner,
	setActivePreset,
	unequipSlot,
} from "../../services/inventory";
import { ownedWearables } from "../../services/inventory/loadout-owned";
import {
	getWeaponLoadout,
	setWeapon,
} from "../../services/inventory/loadout-weapons";
import { refreshGameTitles } from "../../services/titles/game-tag";
import { loadoutLimit, me, presetSchema, slotParams } from "./shared";

/** Re-send the player's game tag after a possible change of the worn title. */
const titleChanged = (owner: Owner) => refreshGameTitles([owner.steamId]);

const presetId = z
	.number()
	.int()
	.min(0)
	.max(LOADOUT_PRESETS - 1);
const slotId = z.number().int().min(0);

const ownedWearablesSchema: z.ZodType<OwnedWearablesResponse> = z.object({
	activePreset: presetId,
	items: z.array(
		z.object({
			id: z.string(),
			itemId: z.string(),
			slots: z.array(slotId),
			worn: z.array(
				z.object({ label: z.string(), preset: presetId, slot: slotId })
			),
		})
	),
});

/** A path parameter as the number it must be. */
const weaponParams = z.object({
	classType: z.coerce.number().pipe(weaponClassTypeSchema),
	preset: presetSchema,
	slot: z.coerce.number().pipe(weaponSlotSchema),
});

export const loadoutRoutes = new Hono<AppEnv>()
	/** loadout.php */
	.get("/loadout", requireUser, async (c) => {
		const profile = currentProfile(c);
		const loadout = await getLoadout(profile.userId);
		return c.json({
			activePreset: profile.gameSettings?.loadoutPreset ?? 0,
			...loadout,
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
			const body: OwnedWearablesResponse = {
				activePreset: profile.gameSettings?.loadoutPreset ?? 0,
				items: await ownedWearables(profile.userId),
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
		validate("json", z.object({ preset: presetSchema })),
		async (c) => {
			const owner = me(c);
			const res = await setActivePreset(owner, c.req.valid("json").preset);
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
				const equipped = await equipItem(owner, body.inventoryId, preset, slot);
				if (slot === TITLE_SLOT_ID) {
					await titleChanged(owner);
				}
				return c.json({ slot: equipped });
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
			const res = await unequipSlot(owner, preset, slot);
			if (slot === TITLE_SLOT_ID) {
				await titleChanged(owner);
			}
			return c.json({ slot: res });
		}
	)

	/** unequip_all.php */
	.delete(
		"/loadout/:preset",
		requireUser,
		loadoutLimit,
		validate("param", z.object({ preset: presetSchema })),
		async (c) => {
			const owner = me(c);
			const res = await clearPreset(owner, c.req.valid("param").preset);
			await titleChanged(owner);
			return c.json(res);
		}
	);
