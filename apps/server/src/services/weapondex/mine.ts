// What the viewer has to do with the weapons of the Weapondex (#4586): the ones
// they have had, and the copies they have now.
import { itemImageUrl } from "@hype/contracts/items";
import type { RandomWeaponTier } from "@hype/contracts/random-weapons";
import {
	WEAPON_DEX_MINE_MAX,
	type WeaponDexMineResponse,
} from "@hype/contracts/weapons/dex";
import {
	InventoryItemModel,
	ItemHistoryModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { type FindEntry, petFinds } from "../inventory/pets/finds";
import { type RatedWeapon, weaponRarity } from "../inventory/weapon-rarity";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { cardWeapon, looksOf } from "./weapons";

type ObjectId = mongoose.Types.ObjectId;

/** The card of each item with a weapon among `itemIds`. */
async function cardsOfItems(
	itemIds: readonly ObjectId[]
): Promise<Map<string, number>> {
	const items = await StoreItemModel.find(
		{
			_id: { $in: itemIds },
			type: KEPT_WEAPON_ITEM_TYPE,
			weaponKey: { $type: "string" },
		},
		{ weaponKey: 1 }
	).lean();
	return new Map(
		items.flatMap(({ _id, weaponKey }) => {
			// "<source>:<TF2's number>:…" (kept-weapon-def.ts).
			const card = cardWeapon(Number(weaponKey?.split(":")[1]))?.id;
			return card === undefined ? [] : [[String(_id), card] as const];
		})
	);
}

/**
 * The cards of every weapon that was theirs at some time, sold or not. As in
 * the pet book, one in a present from somebody else does not count until it is
 * open: the page would tell what is in it.
 */
export async function foundCards(userId: ObjectId): Promise<number[]> {
	const itemIds = await ItemHistoryModel.distinct("itemId", {
		userIds: userId,
	});
	const cards = await cardsOfItems(itemIds);
	if (cards.size === 0) {
		return [];
	}
	const weapons = itemIds.filter((id) => cards.has(String(id)));
	const serials = await ItemHistoryModel.distinct("serial", {
		itemId: { $in: weapons },
		userIds: userId,
	});
	const entries = await ItemHistoryModel.find(
		{ serial: { $in: serials } },
		{ _id: 0, at: 1, event: 1, holderId: 1, itemId: 1, serial: 1 }
	)
		.sort({ seq: 1, serial: 1 })
		.lean<FindEntry[]>();
	const found = new Set(
		petFinds(entries).flatMap(({ itemId, userId: finder }) => {
			const card = cards.get(itemId);
			return finder === String(userId) && card !== undefined ? [card] : [];
		})
	);
	return [...found].sort((a, b) => a - b);
}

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
