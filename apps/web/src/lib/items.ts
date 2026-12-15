// Item presentation helpers shared by every package's UI (inventory, shop,
// market, casino, coinflip, challenges). Mirrors the server's resolver, so
// raw legacy paths and already-resolved API URLs both render correctly.
import { itemImageUrl as resolveItemImage } from "@hype/contracts/items";

import { brandCardStill } from "@/components/items/brand-cards/spec";

export {
	ITEM_IMAGE_RANDOM,
	ITEM_IMAGE_UNKNOWN,
	ITEM_QUALITIES,
	type ItemQuality,
	normalizeQuality,
	QUALITY_RGB,
	qualityColor,
} from "@hype/contracts/items";

/**
 * The URL of an item's picture. titan.tf's own cards (Titan+ Access Pass,
 * gift cards) get their drawn still instead of the old wordmark picture,
 * for the places that show a plain image (ItemImg draws the live card).
 */
export function itemImageUrl(path: string | null | undefined): string {
	return brandCardStill(path) ?? resolveItemImage(path);
}
