// The copies the viewer has now of a weapon of the Weapondex (#4586). The
// weapons they have had are in found.ts.
import { itemImageUrl } from "@hype/contracts/items";
import type { RandomWeaponTier } from "@hype/contracts/random-weapons";
import {
	WEAPON_DEX_MINE_MAX,
	type WeaponDexMineResponse,
} from "@hype/contracts/weapons/dex";
import { InventoryItemModel, type mongoose, StoreItemModel } from "@hype/db";

import { type RatedWeapon, weaponRarity } from "../inventory/weapon-rarity";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { looksOf } from "./weapons";

type ObjectId = mongoose.Types.ObjectId;

interface OwnRow {
	_id: ObjectId;
	itemId: ObjectId;
	serial?: number | null;
	weapon: RatedWeapon & { tier?: RandomWeaponTier | null; title: string };
}

/** The copies of a weapon a player has, the newest first. */
export async function myWeapons(
	userId: ObjectId,
	card: number
): Promise<WeaponDexMineResponse> {
	const filter = {
		userId,
		"weapon.defindex": { $in: looksOf(card) },
		...NOT_WRAPPED,
	};
	const [rows, total] = await Promise.all([
		InventoryItemModel.find(filter, { itemId: 1, serial: 1, weapon: 1 })
			.sort({ _id: -1 })
			.limit(WEAPON_DEX_MINE_MAX)
			.lean<OwnRow[]>(),
		InventoryItemModel.countDocuments(filter),
	]);
	const items = await StoreItemModel.find(
		{ _id: { $in: rows.map(({ itemId }) => itemId) } },
		{ image: 1 }
	).lean();
	const images = new Map(
		items.map(({ _id, image }) => [
			String(_id),
			image ? itemImageUrl(image) : null,
		])
	);
	return {
		total,
		weapons: rows.map(({ _id, itemId, serial, weapon }) => ({
			id: String(_id),
			image: images.get(String(itemId)) ?? null,
			rarity: weaponRarity(weapon),
			serial: serial ?? null,
			tier: weapon.tier ?? null,
			title: weapon.title,
		})),
	};
}
