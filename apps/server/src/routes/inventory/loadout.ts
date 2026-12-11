// Loadout (loadout.php, load_inventory_items_for_loadout.php, equip_item.php,
// random_item.php, unequip_item.php, unequip_all.php). Every mutation sets
// state (PUT/PATCH/DELETE), so retries are naturally idempotent.
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentProfile,
	objectId,
	requireUser,
	validate,
} from "../../lib/http";
import { randomizeAndRoll } from "../../services/game/items/rolls";
import {
	clearPreset,
	equipItem,
	getLoadout,
	getLoadoutSlot,
	loadoutOptions,
	setActivePreset,
	unequipSlot,
} from "../../services/inventory";
import { loadoutLimit, me, presetSchema, slotParams } from "./shared";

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

	/** loadout.php POST loadout_preset */
	.patch(
		"/loadout/active",
		requireUser,
		loadoutLimit,
		validate("json", z.object({ preset: presetSchema })),
		async (c) =>
			c.json(await setActivePreset(me(c), c.req.valid("json").preset))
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
				return c.json({
					slot: await equipItem(owner, body.inventoryId, preset, slot),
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
			const { preset, slot } = c.req.valid("param");
			return c.json({ slot: await unequipSlot(me(c), preset, slot) });
		}
	)

	/** unequip_all.php */
	.delete(
		"/loadout/:preset",
		requireUser,
		loadoutLimit,
		validate("param", z.object({ preset: presetSchema })),
		async (c) => c.json(await clearPreset(me(c), c.req.valid("param").preset))
	);
