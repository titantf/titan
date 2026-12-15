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

/**
 * Shelves of a player's market stall: every active listing uses one, a Shelf
 * Expander adds more. Mystery boxes and buy orders use none.
 *
 * The shelves are kept as `Profile.maxSlots`, the extra backpack slots the
 * old Backpack Expander gave: every `slotsPerShelf` of them is one shelf on
 * top of `base`, so accounts that used Backpack Expanders keep what they
 * earned. A Shelf Expander (`Item_BackpackExpander`) adds `perExpander`
 * shelves, the same +100 / +200 slots as before.
 */
export const SHELF_RULES = {
	/** Shelves every player starts with. */
	base: 5,
	/** The most shelves a stall can have. */
	cap: 30,
	/** Shelves one expander adds, by quality. */
	perExpander: { Epic: 1, Legendary: 2 } as Readonly<Record<string, number>>,
	/** Extra backpack slots that make one shelf. */
	slotsPerShelf: 100,
} as const;

/** The item function of the Shelf Expander (its legacy name). */
export const SHELF_EXPANDER_FUNCTION = "Item_BackpackExpander";

/** Shelves of an account with these extra slots (`Profile.maxSlots`). */
export const shelvesFromSlots = (extraSlots: number): number =>
	Math.min(
		SHELF_RULES.cap,
		SHELF_RULES.base +
			Math.floor(Math.max(0, extraSlots || 0) / SHELF_RULES.slotsPerShelf)
	);
