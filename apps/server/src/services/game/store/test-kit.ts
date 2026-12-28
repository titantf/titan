// Shared fixtures of the store domain suites (store.test.ts, cheat-codes.test.ts):
// players, the seeded catalogue, inventory rows and one-result lookups.
import {
	GameQuestStateModel,
	InventoryItemModel,
	type mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	BASKET_OF_EGGS_IDS,
	type EventResult,
	STACK_OF_CHESTS_TABLE,
} from "@hype/game-contract";

import { grantItems } from "../../inventory/testing";
import { clearGameDb } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { clearCatalogCache } from "./catalog";

export const A = "76561198000004321";
export const B = "76561198000000001";

/** The models whose indexes the store suites need (`setupGameTests`). */
export const STORE_MODELS = [
	"BuddyBond",
	"CartItem",
	"CheatCode",
	"CheatCodeLock",
	"GamePinata",
	"GameStoreRefund",
	"LoadoutSlot",
	"PartyPack",
	"PlayerSpell",
	"ShopPurchase",
] as const;

export type ItemId = mongoose.Types.ObjectId | undefined;

/** Before each test: an empty database and a cold catalogue cache. */
export async function resetStore(): Promise<void> {
	await clearGameDb();
	clearCatalogCache();
}

interface Seed {
	function?: string;
	legacyId: number;
	name?: string;
	price?: number;
	quality?: string;
	sale?: number;
	type?: string;
}

export async function seedItems(items: Seed[]) {
	const docs = await StoreItemModel.insertMany(
		items.map((i) => ({
			function: i.function ?? "",
			legacyId: i.legacyId,
			name: i.name ?? `Item ${i.legacyId}`,
			price: i.price ?? 0,
			quality: i.quality ?? "Common",
			sale: i.sale ?? 0,
			type: i.type ?? "Miscellaneous",
		}))
	);
	return new Map(docs.map((d) => [d.legacyId as number, d._id]));
}

export const SHOP_ITEM = 5001;
export const CONSUMABLE = 5002;
export const STACK = 5003;
export const BASKET = 5004;
export const CHEST = 5005;
export const GIFT_CARD = 5006;
export const EXP_PACK = 5007;
export const REFUND = 5008;
export const EXPANDER = 5009;
export const FRAGMENT = 5010;
export const QUEST_ALTER = 5011;
export const PLUS_GIFT = 5012;

export async function seedCatalog() {
	return await seedItems([
		{
			legacyId: SHOP_ITEM,
			name: "Fancy Trail",
			price: 1000,
			sale: 0.2,
			type: "Trail",
		},
		{
			function: "Item_Nuke",
			legacyId: CONSUMABLE,
			name: "Nuke",
			price: 500,
			quality: "Epic",
			type: "Consumable",
		},
		{
			function: "Item_StackOfChests",
			legacyId: STACK,
			name: "Stack of Chests",
			price: 2000,
			type: "Consumable",
		},
		{
			function: "Item_BasketOfEggs",
			legacyId: BASKET,
			name: "Basket of Eggs",
			price: 2000,
			type: "Consumable",
		},
		{
			function: "Chest",
			legacyId: CHEST,
			name: "Mystic Chest",
			price: 300,
			quality: "Uncommon",
			type: "Chest",
		},
		{ function: "Item_Gift25", legacyId: GIFT_CARD, name: "$25 Gift Card" },
		{
			function: "Item_EXPPack500",
			legacyId: EXP_PACK,
			name: "500 EXP Pack",
			price: 100,
		},
		{ function: "Item_Refund", legacyId: REFUND, name: "Refund Token" },
		{
			function: "Item_BackpackExpander",
			legacyId: EXPANDER,
			name: "Shelf Expander",
			quality: "Epic",
		},
		{
			function: "Chest_SupplyDrop_Fragment",
			legacyId: FRAGMENT,
			name: "Supply Drop Fragment",
		},
		{
			function: "Item_QuestAlter",
			legacyId: QUEST_ALTER,
			name: "Quest Alter",
			// never a fragment roll (no roll is Sacred and the Exotic eggs stop
			// any rarer one), so ownership checks stay exact; not Titanium: a
			// collectable is never used (#821)
			quality: "Sacred",
			type: "Consumable",
		},
		{ function: "Item_GiftPlus", legacyId: PLUS_GIFT, name: "Titan+ Gift" },
		// chest drops / server-wide grants
		{
			legacyId: 6001,
			name: "Rare Hat",
			price: 100,
			quality: "Rare",
			type: "Name Tag",
		},
		...STACK_OF_CHESTS_TABLE.map((r) => ({
			function: "Chest",
			legacyId: r.legacyId,
			name: `${r.quality} Chest`,
			price: 100,
			quality: r.quality,
			type: "Chest",
		})),
		...BASKET_OF_EGGS_IDS.map((id) => ({
			function: "Item_MerasmusEgg",
			legacyId: id,
			name: `Egg ${id}`,
			price: 100,
			quality: "Exotic",
			type: "Consumable",
		})),
		{
			legacyId: 3400,
			name: "Supply Exclusive",
			price: 100,
			quality: "Rare",
			type: "Name Tag",
		},
		{
			function: "Item_Nuke",
			legacyId: 6002,
			name: "Common Nuke",
			price: 50,
			quality: "Common",
			type: "Consumable",
		},
		{ legacyId: 6003, name: "Card", quality: "Common", type: "Trading Card" },
	]);
}

export async function join(
	sim: SimServer,
	steamId: string,
	credits = 0,
	occurredAt?: number
) {
	sim.connect(steamId, undefined, occurredAt);
	await sim.flush();
	await ProfileModel.updateOne({ steamId }, { $set: { credits } });
	return (await ProfileModel.findOne({ steamId }).lean())?.userId;
}

export const profileOf = (steamId: string) =>
	ProfileModel.findOne({ steamId }).lean();

/** `n` copies of `itemId` for a joined player, through the item gateway. */
export async function give(steamId: string, itemId: ItemId, n = 1) {
	const p = await profileOf(steamId);
	if (!p?.userId) {
		throw new Error(`no profile for ${steamId}: join the player first`);
	}
	if (!itemId) {
		throw new Error("give: the item is not in the seeded catalogue");
	}
	const ids = await grantItems({ steamId, userId: p.userId }, itemId, n);
	return ids.map(String);
}

export const owned = async (steamId: string, itemId: ItemId) => {
	const p = await profileOf(steamId);
	return InventoryItemModel.countDocuments({ itemId, userId: p?.userId });
};

// The player replaced a quest at `at` (epoch seconds): the 6 h wait runs from there.
export async function questReplacedAt(steamId: string, at: number) {
	await GameQuestStateModel.updateOne(
		{ userId: (await profileOf(steamId))?.userId },
		{ $set: { lastReplaceAt: new Date(at * 1000), steamId } },
		{ upsert: true }
	);
}

export function only(
	results: Map<string, EventResult>,
	sim: SimServer,
	seq: number
) {
	const r = results.get(sim.eventId(seq));
	if (!r) {
		throw new Error(`no result for seq ${seq}`);
	}
	return r;
}
