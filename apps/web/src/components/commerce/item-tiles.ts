/**
 * The grid of item cards with a price button. Beside the sidebar an iPad's
 * page is far narrower than its window, so between a phone and a wide desktop
 * the cards count the room they have: never so narrow that the price spills
 * out of its button. One a row with very large text (under 19rem).
 */
export const ITEM_TILES =
	"grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] xl:grid-cols-6";
