// Store catalogue. Item definitions have no create API (legacy items were
// managed in the database), so they are upserted with the model (by name).
import { StoreItemModel } from "@hype/db";
import { DEMO_ITEMS } from "../catalogue";
import type { Seeder } from "../context";

export async function seedCatalog(_s: Seeder): Promise<void> {
	for (const [i, item] of DEMO_ITEMS.entries()) {
		// By legacy id first: a renamed seed item (2518 was "Community Crate")
		// keeps its document instead of colliding on the unique legacyId.
		const doc =
			(item.legacyId
				? await StoreItemModel.findOne({ legacyId: item.legacyId })
				: null) ?? (await StoreItemModel.findOne({ name: item.name }));
		const fields = {
			description: item.description,
			featured: item.featured ?? false,
			function: item.function ?? "",
			image: item.image,
			isGiftable: item.price > 0,
			isMarketable: item.marketable ?? false,
			isTradable: item.tradable ?? false,
			...(item.legacyId ? { legacyId: item.legacyId } : {}),
			name: item.name,
			price: item.price,
			quality: item.quality,
			sale: item.sale ?? 0,
			sold: (i * 37) % 400,
			type: item.type,
		};
		if (doc) {
			doc.set(fields);
			await doc.save();
		} else {
			await StoreItemModel.create(fields);
		}
	}
}
