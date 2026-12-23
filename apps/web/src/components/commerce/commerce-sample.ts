// What the commerce screens' skeletons are measured from while the real
// shop, cart, orders and payments load. Layout only: Skullet lays each
// screen out unseen from it and draws bars and blocks in its place, so none
// of it is ever shown. Lists are as long as a usual first screen, so the
// skeleton is as tall as the page it stands in for.

import type { QueueRow } from "./admin-orders";
import type {
	BillingHistory,
	Cart,
	ExchangeOrder,
	GiftShop,
	OrderHistory,
	ShopItem,
	ShopItemDetail,
} from "./types";

/** A fixed time for sample rows (a moving one would change the layout between renders). */
export const SOME_TIME = "2026-01-01T00:00:00.000Z";

/** `count` sample rows made by `make`. */
export const many = <T>(count: number, make: (index: number) => T): T[] =>
	Array.from({ length: count }, (_, index) => make(index));

/**
 * A text item draws its own picture in place (an svg, items/effect-art.tsx),
 * so a sample item in an ItemCard loads no image, and Skullet still draws
 * its picture as one block.
 */
export const DRAWN_ART = { effect: "|Item name", image: "", type: "Head Text" };

function sampleShopItem(index: number): ShopItem {
	return {
		...DRAWN_ART,
		description: "",
		featured: false,
		id: `sample-${index}`,
		legacyId: null,
		name: "Item name",
		previewable: false,
		price: 1000,
		quality: "Unique",
		sale: 0,
		salePrice: 1000,
	};
}

/** Two rows of the shop grid at its widest. */
export const SAMPLE_SHOP_ITEMS: ShopItem[] = many(12, sampleShopItem);

/** The gift shop's sections, one row each. */
export const SAMPLE_GIFT_SHOP: GiftShop = {
	cheatcodes: many(6, sampleShopItem),
	exppacks: many(4, sampleShopItem),
	giftcards: many(4, sampleShopItem),
	plus: many(4, sampleShopItem),
};

/**
 * The inspect dialog of a plain item (not a text item: that one adds a
 * preview). The dialog draws its picture as a block in a sample.
 */
export const SAMPLE_ITEM_DETAIL: ShopItemDetail = {
	...sampleShopItem(0),
	description: "A line or two about the item, as long as a usual one.",
	effect: null,
	purchasable: true,
	type: "Hat",
	variants: [],
};

/** A cart with a few lines in it. */
export const SAMPLE_CART: Cart = {
	count: 3,
	lines: many(3, (index) => ({
		item: sampleShopItem(index),
		lineTotal: 1000,
		quantity: 1,
		unitPrice: 1000,
	})),
	total: 3000,
};

function sampleOrder(index: number): ExchangeOrder {
	return {
		amount: 24,
		date: SOME_TIME,
		gemsSpent: 0,
		id: `sample-order-${index}`,
		invoice: 10_000 + index,
		priceCents: 4800,
		status: "delivered",
		txHash: "",
		type: "Buy Keys",
	};
}

/** A page of exchange orders. */
export const SAMPLE_ORDER_HISTORY: OrderHistory = {
	items: many(8, sampleOrder),
	limit: 50,
	page: 1,
	pages: 1,
	pendingCount: 0,
	total: 8,
};

/** A player with a few payments of each kind and no gift card. */
export const SAMPLE_BILLING: BillingHistory = {
	donations: many(3, (index) => ({
		amountCents: 500,
		currency: "USD",
		date: SOME_TIME,
		id: `sample-donation-${index}`,
		invoice: 20_000 + index,
		months: 1,
	})),
	gems: many(2, (index) => ({ ...sampleOrder(index), type: "Buy Gems" })),
	giftcards: [],
	payments: many(2, (index) => ({
		amountCents: 1000,
		createdAt: SOME_TIME,
		currency: "USD",
		id: `sample-payment-${index}`,
		productName: "Credits pack",
		slug: "credits",
		status: "fulfilled",
	})),
	subscription: null,
};

/** The player in the staff order screens: no picture, so none loads. */
const SAMPLE_PLAYER: QueueRow["user"] = {
	avatar: "",
	gems: 12_500,
	id: "sample-user",
	name: "Player name",
	steamId: "76561197960265728",
	tradeUrl: "https://steamcommunity.com/tradeoffer/new/",
};

/** The staff delivery queue on a usual day. */
export const SAMPLE_ORDER_QUEUE: { items: QueueRow[] } = {
	items: many(6, (index) => ({
		amount: 24,
		count: 1,
		date: SOME_TIME,
		status: "pending",
		type: "Buy Keys",
		user: { ...SAMPLE_PLAYER, id: `sample-user-${index}` },
	})),
};

/** One player's exchange orders, for staff. */
export const SAMPLE_USER_ORDERS: {
	orders: ExchangeOrder[];
	user: QueueRow["user"];
} = {
	orders: many(8, sampleOrder),
	user: SAMPLE_PLAYER,
};
