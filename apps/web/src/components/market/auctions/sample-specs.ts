// The sample auctions of the preview page, one line of facts each. The bids
// are generated from them (`sample-auctions.ts`).
import type { MarketItem } from "@/components/market/types";

import { DAY_MS, HOUR_MS, MINUTE_MS } from "./auction-rules";
import { item } from "./sample-items";

export type Stake = "leading" | "none" | "outbid" | "seller";

export interface Spec {
	bidders?: number;
	bids: number;
	buyout?: number;
	/** Late bids that moved the end (only with `left` under 5 minutes). */
	extensions?: number;
	id: string;
	item: MarketItem;
	/** Ms until the end; negative: ended that long ago. */
	left: number;
	median?: number;
	stake?: Stake;
	start: number;
}
const m = (minutes: number, seconds = 0) =>
	minutes * MINUTE_MS + seconds * 1000;

export const SPECS: Spec[] = [
	{
		bidders: 5,
		bids: 14,
		extensions: 2,
		id: "closing",
		item: item("Wailing Soul", "Lost", "soul.png", 0, "Passive"),
		left: m(2, 14),
		median: 4600,
		stake: "outbid",
		start: 2500,
	},
	{
		bids: 4,
		id: "closing-2",
		item: item("Battle Cry", "Rare", "battle_cry.png", 700),
		left: m(4, 41),
		start: 400,
	},
	{
		bids: 7,
		buyout: 4000,
		id: "leading",
		item: item("Earbuds", "Legendary", "miscellaneous/earbuds.png", 2500),
		left: m(38, 20),
		median: 1900,
		stake: "leading",
		start: 1200,
	},
	{
		bids: 3,
		buyout: 2400,
		id: "buyout",
		item: item("Strangifier", "Epic", "miscellaneous/strangifier.png", 1500),
		left: m(52),
		start: 800,
	},
	{
		bidders: 4,
		bids: 9,
		id: "watching",
		item: item(
			"Showstopper Taunt Effect",
			"Legendary",
			"taunt_effect_3.png",
			1500,
			"Taunt Effect"
		),
		left: 3 * HOUR_MS + m(12, 33),
		median: 1226,
		start: 600,
	},
	{
		bidders: 6,
		bids: 11,
		id: "gift",
		item: item("Haunted Gift", "Exotic", "haunted_gift.png", 0),
		left: 5 * HOUR_MS + m(40),
		start: 1500,
	},
	{
		bids: 5,
		id: "seller",
		item: item("Spellbook", "Epic", "spellbook.png", 1300, "Passive"),
		left: 9 * HOUR_MS + m(4),
		median: 690,
		stake: "seller",
		start: 500,
	},
	{
		bids: 2,
		id: "sandvich",
		item: item("Sandvich", "Uncommon", "sandvich.png", 300),
		left: 14 * HOUR_MS,
		start: 50,
	},
	{
		bids: 0,
		buyout: 7500,
		id: "no-bids",
		item: item("Locked Safe", "Corrupted", "miscellaneous/locked_safe.png", 0),
		left: DAY_MS + 2 * HOUR_MS,
		start: 3000,
	},
	{
		bidders: 4,
		bids: 8,
		id: "bucket",
		item: item("Gib Bucket", "Titanium", "gib_bucket.png", 0),
		left: DAY_MS + 9 * HOUR_MS,
		stake: "outbid",
		start: 6000,
	},
	{
		bids: 0,
		id: "seller-fresh",
		item: item("Skull Charm", "Rare", "skull.png", 650, "Passive"),
		left: 2 * DAY_MS + 5 * HOUR_MS,
		stake: "seller",
		start: 300,
	},
	{
		bids: 0,
		id: "tag",
		item: item("Name Tag", "Common", "name_tag.png", 100),
		left: 2 * DAY_MS + 20 * HOUR_MS,
		start: 25,
	},
	{
		bids: 6,
		id: "orb",
		item: item("Green Orb", "Uncommon", "greenorb.png", 400),
		left: 6 * DAY_MS,
		start: 120,
	},
	{
		bids: 6,
		id: "won",
		item: item("Medic Call", "Rare", "medic_call.png", 900),
		left: -3 * HOUR_MS,
		stake: "leading",
		start: 350,
	},
	{
		bids: 8,
		id: "lost",
		item: item("Trail", "Epic", "trail.png", 1200),
		left: -DAY_MS,
		stake: "outbid",
		start: 500,
	},
	{
		bids: 6,
		id: "sold",
		item: item("Death Sound", "Uncommon", "death_sound.png", 500),
		left: -5 * HOUR_MS,
		stake: "seller",
		start: 200,
	},
	{
		bids: 0,
		id: "unsold",
		item: item("Bottle", "Common", "bottle.png", 150),
		left: -2 * DAY_MS,
		stake: "seller",
		start: 200,
	},
];
