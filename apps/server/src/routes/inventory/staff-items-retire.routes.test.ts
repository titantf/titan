// Retire and restore: a retired item leaves every place that sells or hands
// out items (one test per place), copies players own keep working, and
// restoring puts it back.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { searchRewardItems } from "../../services/challenges/factory-rewards";
import {
	getItemDetail,
	listCatalog,
	listGiftShop,
} from "../../services/commerce/catalog";
import { buyItem } from "../../services/commerce/shop";
import { rollRandomItem } from "../../services/game/economy/loot";
import { randomRewardItem } from "../../services/game/quests-law/missions";
import {
	catalogPage,
	catalogSection,
	clearCatalogCache,
} from "../../services/game/store/catalog";
import { craftSet, openChest, sellItem } from "../../services/inventory";
import {
	type Cast,
	call,
	changesFor,
	db,
	detailOf,
	eachInTurn,
	errorCode,
	giveCopies,
	ITEMS,
	seedItem,
	setUpCast,
	staffLogFor,
	type TestUser,
	tearDown,
} from "../../testing/staff-items-harness";

let cast: Cast;
const ROLLS = 40;

const retire = (
	id: string,
	user: TestUser = cast.root,
	reason = "season over"
) => call("POST", `${ITEMS}/${id}/retire`, { body: { reason }, user });
const restore = (id: string, reason = "back for the event") =>
	call("POST", `${ITEMS}/${id}/restore`, {
		body: { reason },
		user: cast.root,
	});

const ownerOf = (user: TestUser) => ({
	steamId: user.steamId,
	userId: user.id,
});

async function retired(fields: Record<string, unknown>): Promise<string> {
	const id = await seedItem(fields);
	expect((await retire(id)).status).toBe(200);
	return id;
}

const shopIds = async () =>
	(
		await listCatalog({
			category: "Any",
			limit: 100,
			order: 1,
			page: 1,
			search: "",
		})
	).items.map((item) => item.id);

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("retire and restore", () => {
	test("retire needs a reason, happens once, and is logged with the copies held", async () => {
		const id = await seedItem({ name: "Retire Me", quality: "Rare" });
		await giveCopies(cast.member, id, 2);
		const bare = await call("POST", `${ITEMS}/${id}/retire`, {
			body: {},
			user: cast.root,
		});
		expect(bare.status).toBe(400);
		const res = await retire(id);
		expect(res.status).toBe(200);
		const { item } = (await res.json()) as {
			item: { retiredAt: string | null; state: string };
		};
		expect(item.state).toBe("retired");
		expect(item.retiredAt).not.toBeNull();
		expect(await errorCode(await retire(id))).toBe("ITEM_ALREADY_RETIRED");
		const [row] = await changesFor(id);
		expect(row).toMatchObject({
			action: "retire",
			ownedCopies: 2,
			ownedPlayers: 1,
			reason: "season over",
		});
		const [line] = await staffLogFor(id);
		expect(line).toContain('retired item "Rare Retire Me"');
		expect(line).toContain("[2 copies held by 1 player]");
		// Price, function and flags are untouched.
		const stored = await db.StoreItemModel.findById(id).lean();
		expect(stored?.price).toBe(500);
	});

	test("the log names one copy in the singular", async () => {
		const id = await seedItem({ name: "Only One", quality: "Rare" });
		await giveCopies(cast.member, id, 1);
		expect((await retire(id)).status).toBe(200);
		const [line] = await staffLogFor(id);
		expect(line).toContain("[1 copy held by 1 player]");
	});

	test("restore puts it back; restoring a live item is refused", async () => {
		const id = await retired({ name: "Come Back" });
		expect(await shopIds()).not.toContain(id);
		expect((await restore(id)).status).toBe(200);
		expect(await shopIds()).toContain(id);
		expect((await detailOf(id, cast.admin)).item.retiredAt).toBeNull();
		expect(await errorCode(await restore(id))).toBe("ITEM_NOT_RETIRED");
		expect((await changesFor(id)).map((row) => row.action)).toEqual([
			"restore",
			"retire",
		]);
	});
});

describe("a retired item leaves", () => {
	test("the site shop: list, detail, buy now", async () => {
		const live = await seedItem({ name: "Shop Live" });
		const gone = await retired({ name: "Shop Retired" });
		const ids = await shopIds();
		expect(ids).toContain(live);
		expect(ids).not.toContain(gone);
		expect((await getItemDetail(gone)).purchasable).toBe(false);
		expect((await getItemDetail(live)).purchasable).toBe(true);
		await expect(
			buyItem(cast.member.id, gone, randomUUID())
		).rejects.toMatchObject({ code: "NOT_PURCHASABLE" });
	});

	test("the gift shop: gift cards, Titan Plus gifts and EXP packs", async () => {
		const live = await seedItem({ function: "Item_Gift5", name: "Gift Live" });
		const gone = [
			await retired({ function: "Item_Gift10", name: "Gift Retired" }),
			await retired({ function: "Item_GiftPlus", name: "Plus Retired" }),
			await retired({ function: "Item_EXPPack500", name: "EXP Retired" }),
		];
		const shop = await listGiftShop();
		const ids = [...shop.giftcards, ...shop.plus, ...shop.exppacks].map(
			(item) => item.id
		);
		expect(ids).toContain(live);
		for (const id of gone) {
			expect(ids).not.toContain(id);
		}
	});

	test("the game's shop catalog: gone in the delta, out of the count", async () => {
		const id = await seedItem({ name: "Game Shop Item" });
		// The seed wrote to the database directly: drop the 10 s copy first.
		clearCatalogCache();
		const before = await catalogSection();
		expect((await retire(id)).status).toBe(200);
		const after = await catalogSection();
		expect(after.count).toBe(before.count - 1);
		expect(after.rev).toBeGreaterThanOrEqual(before.rev);
		const delta = await catalogPage({ limit: 60, page: 0, since: after.rev });
		expect(delta.items.find((item) => item.id === id)).toMatchObject({
			gone: true,
		});
		const full = await catalogPage({ limit: 60, page: 0 });
		expect(full.items.map((item) => item.id)).not.toContain(id);
		// Page 0 carries the website shop's categories for Browse Shop (#1322),
		// each with its group (#1972).
		expect(full.categories).toContainEqual({
			g: "Sounds and music",
			n: "Battle Cry",
			t: "Battle Call",
		});
		expect(full.categories?.[0]).toEqual({
			g: "Sounds and music",
			t: "Say Sound",
		});
	});

	test("chests: never dropped, and a chest with nothing else to drop is not consumed", async () => {
		// Price 0: the chest is not a drop of its own quality.
		const chest = await seedItem({
			function: "Chest",
			name: "Mythic Test Chest",
			price: 0,
			quality: "Mythic",
			type: "Chest",
		});
		const drop = await retired({ name: "Only Mythic Drop", quality: "Mythic" });
		const [copy] = await giveCopies(cast.member, chest, 1);
		const owner = ownerOf(cast.member);
		await expect(openChest(owner, String(copy?._id))).rejects.toMatchObject({
			code: "CHEST_EMPTY",
		});
		expect(
			await db.InventoryItemModel.exists({ _id: copy?._id })
		).not.toBeNull();
		// Restored, it drops again.
		expect((await restore(drop)).status).toBe(200);
		const opened = await openChest(owner, String(copy?._id));
		expect(opened.item.itemId).toBe(drop);
	});

	test("crafting: supply crates never hold a retired item", async () => {
		const cards = await Promise.all(
			[3201, 3202, 3203, 3204, 3205, 3206, 3207, 3208, 3209].map((legacyId) =>
				seedItem({
					legacyId,
					name: `Card ${legacyId}`,
					price: 0,
					type: "Trading Card",
				})
			)
		);
		await Promise.all(cards.map((card) => giveCopies(cast.mod, card, 1)));
		// One live and one retired candidate for every rarity a crate rolls.
		await eachInTurn(
			["Uncommon", "Rare", "Epic", "Legendary"],
			async (quality) => {
				await seedItem({ name: `Crate ${quality} Live`, quality });
				await retired({ name: `Crate ${quality} Retired`, quality });
			}
		);
		const rewards = await craftSet(ownerOf(cast.mod), 1);
		expect(rewards).toHaveLength(10);
		const retiredIds = new Set(
			(
				await db.StoreItemModel.find({ retiredAt: { $ne: null } }, { _id: 1 })
			).map((doc) => String(doc._id))
		);
		for (const reward of rewards) {
			expect(retiredIds.has(reward.item.itemId)).toBe(false);
		}
	});

	test("drops: loot and team contract rewards never roll it", async () => {
		const gone = new Set([
			await retired({ name: "Retired Consumable", type: "Consumable" }),
			await retired({ name: "Retired Card", type: "Trading Card" }),
			await retired({ name: "Retired Priced Common" }),
		]);
		const session = await db.mongoose.startSession();
		try {
			const ctx = { session } as Parameters<typeof rollRandomItem>[0];
			await eachInTurn(Array.from({ length: ROLLS }), async () => {
				const loot = await rollRandomItem(ctx);
				const reward = await randomRewardItem(session);
				expect(gone.has(String(loot?._id))).toBe(false);
				expect(gone.has(String(reward?._id))).toBe(false);
			});
		} finally {
			await session.endSession();
		}
	});

	test("reward pickers: the challenge factory and the Titanium picker", async () => {
		const live = await seedItem({ name: "Pickable Reward Live" });
		const gone = await retired({ name: "Pickable Reward Retired" });
		const found = (
			await searchRewardItems("Pickable Reward", { isRoot: true })
		).map((item) => item.id);
		expect(found).toContain(live);
		expect(found).not.toContain(gone);
		const res = await call("GET", "/api/inventory/admin/catalog?q=Pickable", {
			user: cast.admin,
		});
		const picker = ((await res.json()) as { items: { itemId: string }[] })
			.items;
		expect(picker.map((item) => item.itemId)).toContain(live);
		expect(picker.map((item) => item.itemId)).not.toContain(gone);
	});

	test("but copies players own keep working: sell back and open", async () => {
		const item = await seedItem({ name: "Owned Then Retired", price: 1000 });
		const [copy] = await giveCopies(cast.member, item, 1);
		expect((await retire(item)).status).toBe(200);
		const sold = await sellItem(ownerOf(cast.member), String(copy?._id));
		expect(sold.payout).toBe(600);

		const chest = await seedItem({
			function: "Chest",
			name: "Owned Chest",
			quality: "Exotic",
			type: "Chest",
		});
		const drop = await seedItem({ name: "Exotic Drop", quality: "Exotic" });
		const [owned] = await giveCopies(cast.member, chest, 1);
		expect((await retire(chest)).status).toBe(200);
		const opened = await openChest(ownerOf(cast.member), String(owned?._id));
		expect(opened.item.itemId).toBe(drop);
	});
});
