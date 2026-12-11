// Trading cards and the festive bundle: drop-only items (legacy: granted by
// the game plugins / events, no purchase API), so copies are granted with the
// inventory service. Pyrolysis (u06, the e2e user) holds a full series-1 set
// plus duplicates, so /inventory/cards shows a craftable set; Sir Sandvich
// (u07) holds part of it; Kritzkrieg (u08) has a Festive Mystery Bundle to use.
import { InventoryItemModel, StoreItemModel } from "@hype/db";

import { grantItems } from "../../../services/inventory/items";
import { CARD_COUNT, CARD_FIRST_LEGACY_ID } from "../catalogue";
import type { Seeder, SeedUser } from "../context";

async function grant(user: SeedUser, legacyId: number, qty = 1) {
	const item = await StoreItemModel.findOne({ legacyId }, { _id: 1 }).lean();
	if (!item) {
		throw new Error(`Missing catalogue item with legacy id ${legacyId}`);
	}
	// Cards drop in game: the history and the drops feed record them as drops.
	await grantItems(
		{ steamId: user.steamId, userId: user.id },
		item._id,
		qty,
		undefined,
		{ cause: { origin: "drop" } }
	);
}

async function holds(user: SeedUser, legacyIds: number[]): Promise<boolean> {
	const items = await StoreItemModel.find(
		{ legacyId: { $in: legacyIds } },
		{ _id: 1 }
	).lean();
	return Boolean(
		await InventoryItemModel.exists({
			itemId: { $in: items.map((i) => i._id) },
			userId: user.id,
		})
	);
}

export async function seedCards(s: Seeder): Promise<void> {
	const series = Array.from(
		{ length: CARD_COUNT },
		(_, i) => CARD_FIRST_LEGACY_ID + i
	);
	const full = s.user("u06");
	if (!(await holds(full, series))) {
		for (const id of series) {
			await grant(full, id);
		}
		// Duplicates (the craft consumes one of each, leaving these).
		await grant(full, series[0] as number, 2);
		await grant(full, series[4] as number);
	}
	const partial = s.user("u07");
	if (!(await holds(partial, series))) {
		for (const id of series.slice(0, 5)) {
			await grant(partial, id);
		}
	}
	const bundle = await StoreItemModel.findOne(
		{ function: "Item_Mystery" },
		{ _id: 1 }
	).lean();
	const festive = s.user("u08");
	if (
		bundle &&
		!(await InventoryItemModel.exists({
			itemId: bundle._id,
			userId: festive.id,
		}))
	) {
		await grantItems(
			{ steamId: festive.steamId, userId: festive.id },
			bundle._id,
			1,
			undefined,
			{ cause: { origin: "event" } }
		);
	}
}
