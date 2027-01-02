// The items a player can craft with (#1658): their blueprints (#1895) and their
// custom weapons, from robots, giants and Legends or with random stats (#1838),
// each with what keeps it out.
// Equipped, favourite and traded ones are in the list with that reason, so the
// page can say why. Broken ones and presents are left out: nothing makes them
// fit. An item listed on the Marketplace has left the inventory.
import { BLUEPRINT_ITEM_TYPE } from "@hype/contracts/blueprint-items";
import type { OwnedItem } from "@hype/contracts/blueprints";
import { quoted } from "@hype/contracts/item-tags";
import { weaponWear } from "@hype/contracts/weapon-wear";
import { InventoryItemModel, type mongoose } from "@hype/db";
import type { KeptWeaponSource } from "@hype/game-contract";

import { tradedCopies } from "../inventory/auto-slot-rules";
import { NOT_BROKEN } from "../inventory/broken";
import { storeCatalog } from "../inventory/catalog-cache";
import { type MarkRead, rolledName, tagText } from "../inventory/copy-marks";
import { weaponStats } from "../inventory/item-stats";
import type { Id } from "../inventory/items";
import { notLent } from "../inventory/lent";
import { weaponRarity } from "../inventory/weapon-rarity";
import { wornCopyIds } from "../inventory/worn-now";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { moveBlockReason } from "../market/tradable";
import { craftItemDef } from "./item-def";

type Session = mongoose.ClientSession | null;

/** Where a craftable weapon was kept from; Titan's own swords are not one. */
export const CRAFT_SOURCES: KeptWeaponSource[] = [
	"chest",
	"find",
	"giant",
	"legend",
	"robot",
];
/**
 * Only the player puts these in, one by one. A Legend's weapon as well, and
 * one with a name or a text of the player's own (#1358).
 */
const BY_HAND: ReadonlySet<string> = new Set(["Exotic", "Mythic"]);

/** A copy, and the hold (#483) and shop rule (#2038) of what is made from it. */
export interface CraftCopy {
	heldUntil?: Date | null;
	item: OwnedItem;
	noResale?: boolean | null;
}

/** The definitions of the blueprints, by id. */
async function blueprintIds(): Promise<string[]> {
	const items = [...(await storeCatalog()).values()];
	return items.flatMap(({ id, type }) =>
		type === BLUEPRINT_ITEM_TYPE ? [id] : []
	);
}

type CraftWeapon = Parameters<typeof weaponRarity>[0] &
	Parameters<typeof weaponStats>[0] &
	Parameters<typeof weaponWear>[0];

type OwnTexts = Pick<MarkRead, "customName" | "customText">;

/** What only a weapon has. A blueprint has none of it, so equal ones stack. */
const weaponFields = (weapon: CraftWeapon, texts: OwnTexts) => ({
	byHand:
		weapon.source === "legend" ||
		BY_HAND.has(weaponRarity(weapon)) ||
		Boolean(tagText(texts.customName) || tagText(texts.customText)),
	single: true,
	stats: weaponStats(weapon),
	wear: weaponWear(weapon),
});

/** The player's own name for a copy, with the real one next to it. */
function shownName(name: string, { customName }: OwnTexts): string {
	const own = tagText(customName);
	return own ? `${quoted(own)} (${name})` : name;
}

export async function craftCopies(
	userId: Id,
	session: Session = null
): Promise<CraftCopy[]> {
	const rows = await InventoryItemModel.find(
		{
			$or: [
				{ "weapon.source": { $in: CRAFT_SOURCES } },
				{ itemId: { $in: await blueprintIds() } },
			],
			userId,
			...NOT_BROKEN,
			...NOT_WRAPPED,
			...notLent(),
		},
		{
			customName: 1,
			customText: 1,
			favourite: 1,
			heldUntil: 1,
			itemId: 1,
			noResale: 1,
			shiny: 1,
			weapon: 1,
		}
	)
		.sort({ _id: -1 })
		.session(session)
		.lean();
	if (rows.length === 0) {
		return [];
	}
	const worn = await wornCopyIds(
		userId,
		rows.map(({ itemId }) => itemId),
		session
	);
	const traded = await tradedCopies(userId, session);
	const catalog = await storeCatalog(rows.map((row) => String(row.itemId)));
	return rows.flatMap((row) => {
		const def = catalog.get(String(row.itemId));
		const { weapon } = row;
		if (!def) {
			return [];
		}
		const id = String(row._id);
		// An item staff made untradable can not become a kit that can be traded.
		const tradable = moveBlockReason(def, "trade") === null;
		const itemDef = craftItemDef(def);
		const item: OwnedItem = {
			...itemDef,
			...(weapon ? weaponFields(weapon, row) : {}),
			acquiredAt: row._id.getTimestamp().toISOString(),
			equipped: worn.has(id),
			favourite: Boolean(row.favourite),
			id,
			inTrade: traded.has(id),
			listed: false,
			name: shownName(
				(weapon ? rolledName(weapon) : null) ?? itemDef.name,
				row
			),
			...(row.shiny ? { shiny: true } : {}),
			tradable,
			uncraftable: !tradable,
		};
		return [{ heldUntil: row.heldUntil, item, noResale: row.noResale }];
	});
}
