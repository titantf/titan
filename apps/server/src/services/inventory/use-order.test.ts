// The order in which copies are used up (titantf/titan#5274, #5275): plain ones,
// then those in a trade, then favourites; a sealed Time Capsule is never taken
// for one that is ready.
import { describe, expect, test } from "bun:test";
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import {
	InventoryItemModel,
	mongoose,
	TradeItemModel,
	TradeOfferModel,
	TradePostModel,
} from "@hype/db";

import { nextChestIds } from "./chest-list";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { nextEggIds, petStock } from "./pets/stock";
import { grantItems } from "./testing";
import { TIME_CAPSULE_FUNCTION } from "./time-capsule";
import { copyToUse, type UsedCopy } from "./use-order";

setupInventoryDatabase();

const DAY_MS = 86_400_000;

/** `n` copies of a new item, the oldest first. */
async function copies(n: number, fields: Record<string, unknown>) {
	const item = await makeItem(fields);
	const ids = (await grantItems(currentOwner(), item._id, n)).map(String);
	return { ids, item };
}

/** Puts a copy in a pending trade offer of the owner. */
async function offer(id: string | undefined, itemId: mongoose.Types.ObjectId) {
	const owner = currentOwner();
	const trade = await TradeOfferModel.create({
		partnerId: new mongoose.Types.ObjectId(),
		partnerSteamId: "76561197960265730",
		senderId: owner.userId,
		senderSteamId: owner.steamId,
		status: "pending",
	});
	await TradeItemModel.create({
		inventoryItemId: id,
		itemId,
		ownerId: owner.userId,
		tradeId: trade._id,
	});
}

const mark = (id: string | undefined, fields: Record<string, unknown>) =>
	InventoryItemModel.updateOne({ _id: id }, { $set: fields });

const CHEST = {
	function: "Chest",
	name: "Order Chest",
	price: 0,
	quality: "Rare",
};
const EGG = { name: "Order Egg", type: PET_EGG_ITEM_TYPE };

describe("on the website", () => {
	test("chests: plain, in a trade, favourite", async () => {
		const { ids, item } = await copies(4, CHEST);
		const [favourite, offered, posted, plain] = ids;
		const owner = currentOwner();
		await mark(favourite, { favourite: true });
		await offer(offered, item._id);
		await TradePostModel.create({
			code: "useorder",
			expiresAt: new Date(Date.now() + DAY_MS),
			has: [{ inventoryItemId: posted, itemId: item._id }],
			slot: 0,
			status: "open",
			steamId: owner.steamId,
			userId: owner.userId,
		});
		expect(await nextChestIds(owner.userId, 5)).toEqual(
			[plain, offered, posted, favourite].map(String)
		);
	});

	test("eggs: the same, also for the one to hatch alone", async () => {
		const { ids, item } = await copies(3, EGG);
		const [favourite, offered, plain] = ids;
		const { userId } = currentOwner();
		await mark(favourite, { favourite: true });
		await offer(offered, item._id);
		const single = async () => (await petStock(userId)).eggs[0]?.id;

		expect(await nextEggIds(userId, 5)).toEqual(
			[plain, offered, favourite].map(String)
		);
		expect(await nextEggIds(userId, 1)).toEqual([String(plain)]);
		expect(await single()).toBe(String(plain));
		await InventoryItemModel.deleteOne({ _id: plain });
		expect(await single()).toBe(String(offered));
	});
});

describe("in the game", () => {
	/** The copy that is used when the game sends `id`. */
	async function used(
		id: string | undefined,
		item: { _id: mongoose.Types.ObjectId; function?: string | null }
	) {
		const sent = await InventoryItemModel.findById(id).lean<UsedCopy>();
		if (!sent) {
			throw new Error("no such copy");
		}
		const session = await mongoose.startSession();
		try {
			return await copyToUse(currentOwner().userId, item, sent, session);
		} finally {
			await session.endSession();
		}
	}

	test("a plain copy instead of the oldest one of its row", async () => {
		const { ids, item } = await copies(3, CHEST);
		const [favourite, offered, plain] = ids;
		await mark(favourite, { favourite: true });
		await offer(offered, item._id);
		expect(await used(favourite, item)).toBe(String(plain));
		expect(await used(plain, item)).toBe(String(plain));
		await InventoryItemModel.deleteOne({ _id: plain });
		expect(await used(favourite, item)).toBe(String(offered));
		await InventoryItemModel.deleteOne({ _id: offered });
		expect(await used(favourite, item)).toBe(String(favourite));
	});

	test("never a copy that looks different", async () => {
		const { ids, item } = await copies(3, CHEST);
		const [favourite, shiny, named] = ids;
		await mark(favourite, { favourite: true });
		await mark(shiny, { shiny: true });
		await mark(named, { customName: { text: "Mine" }, favourite: true });
		expect(await used(favourite, item)).toBe(String(favourite));
		// A named copy has a row of its own: the player picked it.
		expect(await used(named, item)).toBe(String(named));
	});

	test("a Time Capsule that is ready instead of a sealed one", async () => {
		const { ids, item } = await copies(2, {
			function: TIME_CAPSULE_FUNCTION,
			name: "Order Capsule",
			price: 0,
			quality: "Rare",
		});
		const [sealed, ready] = ids;
		await mark(sealed, { opensAt: new Date(Date.now() + DAY_MS) });
		await mark(ready, { opensAt: new Date(Date.now() - DAY_MS) });
		expect(await used(sealed, item)).toBe(String(ready));
	});
});
