// Store items as history and feed rows show them (cleaned name, resolved
// image). Shared by ./history-views.ts and ./drops-views.ts.
import { publicEffectFunction } from "@hype/contracts/item-effect-functions";
import type { HistoryItem } from "@hype/contracts/item-history";
import { StoreItemModel } from "@hype/db";

import { type StoreItemLike, toItemDefView } from "./catalog";

export const UNKNOWN_ITEM = (id: unknown): HistoryItem => ({
	id: String(id),
	image: "",
	name: "Unknown item",
	quality: "Common",
	type: "",
});

/** Store items by id (ids that no longer exist are absent). */
export async function loadHistoryItems(
	ids: Iterable<unknown>
): Promise<Map<string, HistoryItem & { description: string }>> {
	const unique = [...new Set([...ids].filter(Boolean).map(String))];
	if (unique.length === 0) {
		return new Map();
	}
	const defs = await StoreItemModel.find({ _id: { $in: unique } }).lean();
	return new Map(
		defs.map((def) => {
			const view = toItemDefView(def as unknown as StoreItemLike);
			return [
				String(def._id),
				{
					description: view.description,
					effect: publicEffectFunction(view),
					id: String(def._id),
					image: view.image,
					name: view.name,
					quality: view.quality,
					type: view.type,
				},
			];
		})
	);
}
