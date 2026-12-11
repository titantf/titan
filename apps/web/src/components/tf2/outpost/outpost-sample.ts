// What the Outpost's skeletons are measured from while the real trades,
// backpack and catalog results load. None of it is ever shown: Skullet lays
// the screen out unseen from it and draws bars and blocks in its place, and
// the tiles inside a sample load no picture. A trade has as many items as a
// usual one, so the skeleton is as tall.

import type {
	CatalogItem,
	Listing,
	OwnedItem,
	TradeComment,
} from "@hype/contracts/tf2-trading";

const NO_ID = "000000000000000000000000";
const NO_STEAM_ID = "76561197960265728";
const SOME_TIME = "2026-01-01T00:00:00.000Z";

const sampleId = (index: number) =>
	`${NO_ID.slice(0, -2)}${String(index).padStart(2, "0")}`;

function sampleOwned(index: number): OwnedItem {
	return {
		assetId: String(index + 1),
		classes: [],
		iconUrl: "",
		name: "Item name",
		spec: { defindex: index + 1 },
		tradable: true,
	};
}

function sampleListing(index: number): Listing {
	return {
		bumpedAt: SOME_TIME,
		closedAt: null,
		commentCount: 0,
		createdAt: SOME_TIME,
		haves: [0, 1, 2].map(sampleOwned),
		hidden: false,
		hiddenReason: null,
		id: sampleId(index),
		note: "",
		owner: {
			id: NO_ID,
			image: null,
			name: "Player name",
			steamId: NO_STEAM_ID,
		},
		status: "open",
		tradeOfferUrl: "",
		wants: [
			{ kind: "currency", price: { keys: 2, scrap: 0 } },
			{ item: sampleOwned(3), kind: "item" },
		],
	};
}

/** Four trades, the first screen of a board. */
export const SAMPLE_TRADES: readonly Listing[] = [0, 1, 2, 3].map(
	sampleListing
);

/** One trade, the page of a shared link. */
export const SAMPLE_TRADE: Listing = sampleListing(0);

/** A backpack's first rows of tiles. */
export const SAMPLE_BACKPACK: readonly OwnedItem[] = Array.from(
	{ length: 21 },
	(_, index) => sampleOwned(index)
);

/** The first comments under a trade. */
export const SAMPLE_COMMENTS: readonly TradeComment[] = [0, 1].map((index) => ({
	author: SAMPLE_TRADE.owner,
	body: "A comment as long as a usual one",
	by: SAMPLE_TRADE.owner.name,
	byOwner: false,
	editedAt: null,
	hidden: false,
	hiddenReason: null,
	id: sampleId(10 + index),
	postId: SAMPLE_TRADE.id,
	when: SOME_TIME,
}));

/** A screen of catalog results. */
export const SAMPLE_CATALOG_ITEMS: readonly CatalogItem[] = Array.from(
	{ length: 8 },
	(_, index) => ({
		classes: [],
		defindex: index + 1,
		iconUrl: "",
		kind: "cosmetic",
		name: "Item name here",
		slot: "cosmetic",
	})
);
