// Proof that a listed item is the poster's: each asset id must be in the
// poster's own Steam backpack and tradable. The backpack itself is read by
// services/tf2/steam (through TradingDeps.backpack).

import type { OwnedItem } from "@hype/contracts/tf2-trading/items";

import type { TradingDeps } from "../deps";
import { Tf2TradingError } from "../errors";

function unavailable(message: string, path: string): Tf2TradingError {
	return new Tf2TradingError(409, "ITEM_UNAVAILABLE", message, {
		issues: [{ message, path }],
	});
}

/**
 * The trader's items with these asset ids, in the order asked. Throws
 * ITEM_UNAVAILABLE naming the first id that is not in the backpack or cannot
 * be traded.
 */
export async function ownedItems(
	deps: TradingDeps,
	steamId: string,
	assetIds: readonly string[],
	path = "haves"
): Promise<OwnedItem[]> {
	const backpack = await deps.backpack(steamId);
	const byAssetId = new Map(backpack.map((item) => [item.assetId, item]));
	return assetIds.map((assetId, index) => {
		const item = byAssetId.get(assetId);
		const at = assetIds.length > 1 ? `${path}.${index}` : path;
		if (!item) {
			throw unavailable(`Asset ${assetId} is not in your Steam backpack`, at);
		}
		if (!item.tradable) {
			throw unavailable(`${item.name} cannot be traded`, at);
		}
		return item;
	});
}
