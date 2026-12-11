// Market limits without zod, for client bundles (`@hype/contracts/market`
// re-exports them next to its schemas).

/** Listing price cap: at most 2× the shop price when the item has one. */
export const LISTING_PRICE_MULTIPLIER = 2;
export const MYSTERYBOX_MAX_ITEMS = 50;
export const MYSTERYBOX_NAME_MAX = 64;
export const MYSTERYBOX_MESSAGE_MAX = 500;
export const TRADE_MAX_ITEMS_PER_SIDE = 200;
export const TRADE_MESSAGE_MAX = 1000;

/**
 * Credits never buy gems, not even from another player: a trade offer or a
 * trade post may not put credits on one side and gems on the other. Gems
 * still go to credits through the exchange (`/gems`, Convert gems).
 */
export const CREDITS_FOR_GEMS_MESSAGE =
	"Credits and gems can't be traded for each other. Trade them for items instead.";

/** One side gives credits and the other gives gems (both counted as amounts above 0). */
export const tradesCreditsForGems = (offer: {
	myCredits: number;
	myGems: number;
	theirCredits: number;
	theirGems: number;
}): boolean =>
	(offer.myCredits > 0 && offer.theirGems > 0) ||
	(offer.myGems > 0 && offer.theirCredits > 0);
