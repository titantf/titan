// Item presentation helpers shared by every package's UI (inventory, shop,
// market, casino, coinflip, challenges). Mirrors the server's resolver, so
// raw legacy paths and already-resolved API URLs both render correctly.
export {
	ITEM_IMAGE_RANDOM,
	ITEM_IMAGE_UNKNOWN,
	ITEM_QUALITIES,
	type ItemQuality,
	itemImageUrl,
	normalizeQuality,
	QUALITY_RGB,
	qualityColor,
} from "@hype/contracts/items";
