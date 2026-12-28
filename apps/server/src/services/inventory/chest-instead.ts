// What a plain rarity chest can give in place of an item of its pools: a weapon
// with random stats (#1838) or a Pet Egg (#3609). One draw decides between
// them, so each has exactly the chance its page shows.
import type { ItemPaint } from "@hype/contracts/item-paint";
import { type StoreItem, StoreItemModel } from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import type { KeptWeapon } from "@hype/game-contract";

import { type ChestEggs, pickEgg } from "./chest-eggs";
import type { ClientSession, StoreItemDoc } from "./items";
import { ensureKeptWeaponDef } from "./kept-weapon-def";
import { chestWeapons } from "./random-weapons/chest";
import { CHANCE_PARTS, chance, rollRandomWeapon } from "./random-weapons/roll";
import { getRandomWeaponSettings } from "./random-weapons/settings";

/** What `openChest` grants for a roll. */
export interface GrantedRoll {
	/** It is a Pet Egg that came in place of the item (#3609). */
	egg?: boolean;
	/** The paint a paintable item came out with (#309). */
	paint?: ItemPaint;
	reward: StoreItemDoc;
	unusual?: number;
	upgraded: boolean;
	/** The weapon with random stats it gave (#1838); `reward` is its definition. */
	weapon?: KeptWeapon;
}

/** What this roll gives in place of an item, or null: then it gives the item. */
export async function rollInstead(
	chest: Pick<StoreItem, "function" | "quality">,
	eggs: ChestEggs | null,
	session: ClientSession
): Promise<GrantedRoll | null> {
	if (chest.function !== "Chest") {
		return null;
	}
	const point = randomInt(0, CHANCE_PARTS);
	const below = (percent: number) => chance(percent, () => point);
	const settings = await getRandomWeaponSettings(session);
	const odds = chestWeapons(chest, settings);
	const weaponPct = odds?.chancePct ?? 0;
	if (odds && below(weaponPct)) {
		const weapon = rollRandomWeapon({
			settings,
			source: "chest",
			tiers: odds.tiers,
		});
		const def = await ensureKeptWeaponDef(weapon, session);
		const reward = await StoreItemModel.findById(def._id, null, {
			session,
		}).lean<StoreItemDoc>();
		return reward && { reward, upgraded: false, weapon };
	}
	if (eggs && below(weaponPct + eggs.chancePct)) {
		const reward = await pickEgg(eggs, session);
		return reward && { egg: true, reward, upgraded: false };
	}
	return null;
}
