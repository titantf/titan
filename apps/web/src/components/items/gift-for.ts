// The occasion of a gift, or how it was given (#1106): the end of a sentence
// such as "Dana gifted Frying Pan to Alex for Secret Santa". The drops feed
// and an item's history use the same words.
import type { ItemGiftVia } from "@hype/contracts/item-origin";

export const GIFT_FOR: Partial<Record<ItemGiftVia, string>> = {
	"basket-of-eggs": " from a Basket of Eggs",
	birthday: " for their birthday",
	gift_wrap: " in Gift Wrap",
	giftapult: " with a Giftapult",
	"secret-santa": " for Secret Santa",
	"stack-of-chests": " from a Stack of Chests",
	supply: " with a supply order",
	trade: " in a trade",
};
