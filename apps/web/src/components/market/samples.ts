// Sample market data for the loading screens (/market, /trading,
// /trading/new). Rendered only inside <SampleSkeleton>, which draws the
// layout as skeleton bones: none of it is ever shown as content.
import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";

import { item } from "./auctions/sample-items";
import type { MarketItem, MarketUser, OfferSide, TradeOffer } from "./types";

const AT = Date.UTC(2026, 0, 1, 12);
const iso = (minutesAgo: number) =>
	new Date(AT - minutesAgo * 60_000).toISOString();

const ITEMS: MarketItem[] = [
	item("Name Paint", "Rare", "name_paint.png", 450),
	item("Vault Key", "Epic", "key.png", 900),
	item("Dust", "Common", "dust.png", 60),
	item("Meat", "Uncommon", "meat.png", 220),
	item("Respawn Effect", "Legendary", "respawn_effect.png", 2100),
	item("Chat Paint", "Rare", "chat_paint.png", 450),
	item("Purple Orb", "Epic", "purpleorb.png", 800),
	item("Dispenser Music", "Uncommon", "dispenser_music.png", 350),
	item("Ubercharge Effect", "Legendary", "ubercharge_effect.png", 2600),
	item("Gift", "Common", "gift.png", 120),
	item("Shelf Expander", "Epic", "miscellaneous/backpack_expander.png", 800),
	item("Name Tag", "Rare", "name_paint.png", 500),
];

const at = (index: number): MarketItem =>
	ITEMS[index % ITEMS.length] ?? item("Dust", "Common", "dust.png", 60);

const SPARK = [4, 6, 5, 7, 6, 8, 7];

/** One page of the listings grid (12 groups, two facets). */
export const SAMPLE_BROWSE_PAGE: BrowsePage = {
	facets: {
		qualities: [
			{ count: 6, value: "Rare" },
			{ count: 6, value: "Epic" },
		],
		types: [{ count: 12, value: "Miscellaneous" }],
	},
	items: ITEMS.map((entry, i) => ({
		count: 3 + i,
		forItemsCount: 0,
		item: entry,
		listedAt: iso(i * 30),
		median24h: entry.price,
		minPrice: entry.price,
		spark: SPARK,
		topOrder: null,
		volume24h: 2 + i,
	})),
	limit: ITEMS.length,
	page: 1,
	pages: 4,
	total: 48,
};

/** The tape, the header facts and the shelves. */
export const SAMPLE_PULSE: MarketPulse = {
	facts: { forSale: 1234, items: 321, openOrders: 56, sold24h: 78 },
	justListed: Array.from({ length: 6 }, (_, i) => ({
		createdAt: iso(i * 5),
		forItems: false,
		id: `sample-listed-${i}`,
		item: at(i + 2),
		price: at(i + 2).price,
	})),
	mostTraded: Array.from({ length: 6 }, (_, i) => ({
		item: at(i + 4),
		median24h: at(i + 4).price,
		minPrice: at(i + 4).price,
		volume24h: 12 - i,
	})),
	ticker: Array.from({ length: 10 }, (_, i) => ({
		approximate: false,
		id: `sample-sale-${i}`,
		item: at(i),
		price: at(i).price,
		soldAt: iso(i * 3),
	})),
	wanted: Array.from({ length: 6 }, (_, i) => ({
		item: at(i + 6),
		minPrice: at(i + 6).price,
		topOrder: at(i + 6).price - 20,
		wanted: 6 - i,
	})),
};

const user = (name: string, index: number): MarketUser => ({
	avatar: `/demo/avatars/0${index % 8}.svg`,
	legacyId: null,
	name,
	nameColor: "",
	steamId: `7656119800000${index}`,
	userId: `sample-user-${index}`,
});

/** The trade partner of the new offer page. */
export const SAMPLE_PARTNER = user("Trade partner", 1);

const side = (
	who: MarketUser,
	first: number,
	count: number,
	credits: number
): OfferSide => ({
	credits,
	gems: 0,
	items: Array.from({ length: count }, (_, i) => ({
		inventoryItemId: `sample-${who.userId}-${i}`,
		item: at(first + i),
	})),
	user: who,
});

const VIEWER = user("You", 7);

/** Two received offers, as the Received box lists them. */
export const SAMPLE_OFFERS: TradeOffer[] = [0, 1].map((i) => ({
	createdAt: iso(60 + i * 90),
	endedAt: null,
	expiresAt: new Date(AT + 13 * 86_400_000).toISOString(),
	id: `sample-offer-${i}`,
	message: "Sample trade offer message",
	partner: side(VIEWER, i * 3, 2, 0),
	ref: `sample-${i}`,
	role: "partner",
	sender: side(user("Sample sender", i + 2), i * 3 + 5, 3, 500),
	status: "pending",
}));
