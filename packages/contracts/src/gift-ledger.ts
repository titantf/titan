// Ledger reasons of gifts bought in the shop. ./ledger adds them to its list.
export const GIFT_LEDGER_REASONS = {
	"shop.cart.gift": { group: "gifts", text: "Gifted a cart" },
	"shop.gift.giftcard": { group: "gifts", text: "Sent a gift card" },
	"shop.gift.item": { group: "gifts", text: "Gifted an item" },
	"shop.gift.plus": { group: "gifts", text: "Sent a Titan+ pass" },
} as const;
