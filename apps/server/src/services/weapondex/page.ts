// The page of one weapon (#4586): what it does, every way to get it, and what
// the Market has of it.
import {
	WEAPON_DEX_SALES_MAX,
	type WeaponDexCard,
	type WeaponDexPage,
	type WeaponSale,
} from "@hype/contracts/weapons/dex";
import { type mongoose, StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_SOURCES } from "@hype/game-contract";

import { cleanItemName } from "../commerce/items";
import { weaponStats } from "../inventory/item-stats";
import { getRandomWeaponSettings } from "../inventory/random-weapons/settings";
import { listedByItem } from "../inventory/staff-items/facts";
import { weaponDexCards } from "./cards";
import { chestsOf, findOf, mvmDrops, poolLines, randomOf } from "./chances";
import { robotIndex } from "./robots";
import { looksOf } from "./weapons";

/** What the key of an item with a weapon starts with (kept-weapon-def.ts). */
const KEY_STARTS = ["random", ...KEPT_WEAPON_SOURCES] as const;

interface WeaponItem {
	_id: mongoose.Types.ObjectId;
	name: string;
	quality?: string | null;
}

/** The items of a weapon that are for sale, the cheapest first. */
async function salesOf(card: number): Promise<WeaponSale[]> {
	const items = await StoreItemModel.find(
		{
			weaponKey: {
				$in: looksOf(card).flatMap((id) =>
					KEY_STARTS.map((start) => new RegExp(`^${start}:${id}:`))
				),
				// As in the partial index, so the query can use it.
				$type: "string",
			},
		},
		{ name: 1, quality: 1 }
	).lean<WeaponItem[]>();
	const listed = await listedByItem(items.map(({ _id }) => _id));
	return items
		.flatMap(({ _id, name, quality }) => {
			const sale = listed.get(String(_id));
			return sale
				? [
						{
							itemId: String(_id),
							listed: sale.n,
							lowest: sale.lowest,
							name: cleanItemName(name),
							rarity: quality ?? "Common",
						},
					]
				: [];
		})
		.sort((a, b) => a.lowest - b.lowest || a.name.localeCompare(b.name))
		.slice(0, WEAPON_DEX_SALES_MAX);
}

export async function weaponDexCard(
	slug: string
): Promise<WeaponDexCard | undefined> {
	return (await weaponDexCards()).find((card) => card.slug === slug);
}

export async function readWeaponPage(
	card: WeaponDexCard
): Promise<WeaponDexPage> {
	const lines = poolLines(card.id);
	const settings = await getRandomWeaponSettings();
	const [chests, forSale, { byCard }] = await Promise.all([
		chestsOf(lines, settings),
		salesOf(card.id),
		robotIndex(),
	]);
	const drops = byCard.get(card.id)?.some(({ noDrop }) => noDrop === null);
	return {
		...card,
		chests,
		find: findOf(lines, settings),
		forSale,
		mvm: drops ? [...mvmDrops()] : [],
		random: randomOf(lines, settings),
		stats: weaponStats({ defindex: card.id }),
	};
}
