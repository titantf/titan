// One new Unusual effect, taunt and stance (#1888), from the unlock to the
// figure: paid once at the price of its kind, a copy in the inventory, worn,
// and never a tile in the shop.
import { describe, expect, test } from "bun:test";
import { SITE_ITEM_TYPE } from "@hype/contracts/site-items";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { sleep } from "bun";

import { setTestEnv } from "../../testing/test-env";
import {
	makeUser,
	profileOf,
	race,
	setupTestDb,
	testDbUrl,
} from "../commerce/test-helpers";
import { writeLookFiles } from "./testing/looks";

setTestEnv({
	DATABASE_URL: testDbUrl("tf2-looks"),
	JOBS_ENABLED: "false",
	TF2_CATALOG_DIR: writeLookFiles(),
});
const { isShopItem, shopCatalogFilter } = await import("../commerce/items");
const { siteStoreItems } = await import("../inventory/site-items");
const { itemiseWardrobeUnlocks } = await import("../inventory/site-unlocks");
const { tf2LookItemId } = await import("../inventory/tf2-look-items");
const { equipWardrobe, takeOffLostWardrobe } = await import("./equip");
const { getCatalog, getWardrobe, ownedItemIds, unlockItem } = await import(
	"./wardrobe"
);

setupTestDb("tf2-looks");

const WARDROBE_ITEM = /^Site_Wardrobe:/;
const key = () => crypto.randomUUID();
const NEW = [
	{ id: "unusual-34", kind: "unusual", price: 36_000 },
	{ id: "taunt-463", kind: "taunt", price: 6000 },
	{ id: "stance-stand_item1-heavy", kind: "stance", price: 1800 },
] as const;

describe("a TF2 look", () => {
	test.each(NEW)("$id: unlocked, in the inventory, worn", async (look) => {
		const { id, kind, price } = look;
		const userId = await makeUser({ credits: 100_000 });
		const { priceCents } = await unlockItem(userId, id, key());
		expect(priceCents).toBe(price);
		expect((await profileOf(userId))?.credits).toBe(100_000 - price);
		expect(await itemiseWardrobeUnlocks(userId)).toBe(1);

		const copies = await InventoryItemModel.find({ userId }).lean();
		expect(copies.map(({ itemId }) => String(itemId))).toEqual([
			String(tf2LookItemId(id)),
		]);
		expect(
			await StoreItemModel.findById(tf2LookItemId(id)).lean()
		).toMatchObject({
			function: `Site_Wardrobe:${id}`,
			price,
			type: SITE_ITEM_TYPE,
		});

		expect(await equipWardrobe(userId, kind, id)).toEqual({
			equipped: { [kind]: id },
		});
		const mine = await getWardrobe(userId);
		expect(mine.owned).toEqual([id]);
		expect(mine.equipped).toEqual({ [kind]: id });
		expect(mine.items.find((item) => item.id === id)).toMatchObject({
			kind,
			priceCents: price,
		});
	});

	test("the last copy leaving takes it off", async () => {
		const userId = await makeUser({ credits: 100_000 });
		await unlockItem(userId, "taunt-463", key());
		await itemiseWardrobeUnlocks(userId);
		await equipWardrobe(userId, "taunt", "taunt-463");
		await InventoryItemModel.deleteMany({ userId });
		expect(await takeOffLostWardrobe(userId)).toBe(1);
		expect((await getWardrobe(userId)).equipped).toEqual({});
	});

	test("one that is sold while it is put on is not worn", async () => {
		const userId = await makeUser({ credits: 100_000 });
		await unlockItem(userId, "taunt-463", key());
		await itemiseWardrobeUnlocks(userId);
		let worn: Promise<string | undefined> = Promise.resolve("never ran");
		await withTransaction(async (session) => {
			await InventoryItemModel.deleteMany({ userId }, { session });
			await takeOffLostWardrobe(userId, session);
			worn = equipWardrobe(userId, "taunt", "taunt-463").then(
				() => "worn",
				(error: { code?: string }) => error.code
			);
			// Time to put it on before the sale commits.
			await Promise.race([worn, sleep(150)]);
		});
		expect(await worn).toBe("NOT_OWNED");
		expect((await getWardrobe(userId)).equipped).toEqual({});
	});

	test("two players at once share one store item", async () => {
		const id = "unusual-57";
		const users = await Promise.all([
			makeUser({ credits: 50_000 }),
			makeUser({ credits: 50_000 }),
		]);
		const { failed } = await race(2, (i) =>
			unlockItem(users[i] as (typeof users)[number], id, key())
		);
		expect(failed).toEqual([]);
		expect(await Promise.all(users.map((u) => ownedItemIds(u)))).toEqual([
			[id],
			[id],
		]);
		expect(
			await StoreItemModel.countDocuments({ function: `Site_Wardrobe:${id}` })
		).toBe(1);
	});

	test("without the credits nothing is written", async () => {
		const userId = await makeUser({ credits: 100 });
		await expect(unlockItem(userId, "unusual-56", key())).rejects.toMatchObject(
			{
				code: "INSUFFICIENT_FUNDS",
			}
		);
		expect((await siteStoreItems("wardrobe", ["unusual-56"])).size).toBe(0);
	});

	test("one not owned can't be worn", async () => {
		const userId = await makeUser();
		await expect(
			equipWardrobe(userId, "taunt", "taunt-463")
		).rejects.toMatchObject({ code: "NOT_OWNED" });
	});
});

describe("the lists", () => {
	test("the shop shows none of them, the full list all", async () => {
		const rows = await StoreItemModel.find({
			function: WARDROBE_ITEM,
		}).lean();
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.filter((row) => isShopItem(row as never))).toEqual([]);
		expect(
			await StoreItemModel.countDocuments({
				...shopCatalogFilter,
				function: WARDROBE_ITEM,
			})
		).toBe(0);
		const ids = new Set((await getCatalog()).items.map(({ id }) => id));
		for (const { id } of NEW) {
			expect(ids.has(id)).toBe(true);
		}
		expect(ids.has("stance-1")).toBe(true);
	});
});
