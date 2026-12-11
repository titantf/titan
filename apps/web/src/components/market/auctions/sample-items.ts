// Sample players, items, inventory and listings for the auctions preview
// page (/auctions-preview). All made up: nothing comes from the live market.
import type {
	InventoryEntry,
	Listing,
	MarketItem,
	MarketUser,
} from "@/components/market/types";

import { HOUR_MS } from "./auction-rules";
import type { MarketViewer } from "./types";

export const SAMPLE_VIEWER: MarketViewer = {
	credits: 6400,
	userId: "sample-viewer",
};

export const iso = (time: number) => new Date(time).toISOString();

export const item = (
	name: string,
	quality: string,
	image: string,
	price: number,
	type = "Miscellaneous"
): MarketItem => ({
	description: `Sample item. ${name} for the auction preview.`,
	id: `sample-${name.toLowerCase().replaceAll(" ", "-")}-${quality.toLowerCase()}`,
	image: `images/items/${image}`,
	legacyId: null,
	name,
	price,
	quality,
	type,
});

const user = (name: string, index: number): MarketUser => ({
	avatar: `/demo/avatars/0${index % 8}.svg`,
	legacyId: null,
	name,
	nameColor: "",
	steamId: `7656119800000${index}`,
	userId: `sample-user-${index}`,
});

export const SAMPLE_SELLER: MarketUser = {
	...user("You", 7),
	userId: SAMPLE_VIEWER.userId,
};
export const SELLERS = [
	"Mika",
	"Dustbowl Dan",
	"rocketjumper",
	"Heavy Lunch",
].map(user);

const expander = (quality: string) =>
	item(
		"Shelf Expander",
		quality,
		"miscellaneous/backpack_expander.png",
		quality === "Epic" ? 800 : 1500
	);

const SPARE: MarketItem[] = [
	item("Name Paint", "Rare", "name_paint.png", 450),
	item("Vault Key", "Epic", "key.png", 900),
	item("Dust", "Common", "dust.png", 60),
	item("Meat", "Uncommon", "meat.png", 220),
	item("Respawn Effect", "Legendary", "respawn_effect.png", 2100),
	item("Chat Paint", "Rare", "chat_paint.png", 450),
	item("Purple Orb", "Epic", "purpleorb.png", 800),
	item("Dispenser Music", "Uncommon", "dispenser_music.png", 350),
	item("Ubercharge Effect", "Legendary", "ubercharge_effect.png", 2600),
	item("Gift", "Common", "gift.png", 0),
];

/** What the viewer can sell: two Shelf Expanders, some items, two favourites. */
export const sampleInventory = (): InventoryEntry[] =>
	[expander("Epic"), expander("Epic"), ...SPARE].map((entry, index) => ({
		favourite: index === 4 || index === 9,
		inventoryItemId: `sample-inventory-${index}`,
		item: entry,
	}));

/** `count` fixed-price listings of the viewer. */
export const sampleListings = (now: number, count: number): Listing[] =>
	Array.from({ length: count }, (_, i) => {
		const entry = SPARE[(i + 5) % SPARE.length] ?? expander("Epic");
		return {
			createdAt: iso(now - (i + 1) * 7 * HOUR_MS),
			forItems: false,
			id: `sample-listing-${i}`,
			item: entry,
			legacyId: null,
			price: Math.max(50, entry.price - 40 + i * 15),
			seller: SAMPLE_SELLER,
			viewerCanFulfil: false,
			wants: [],
		};
	});
