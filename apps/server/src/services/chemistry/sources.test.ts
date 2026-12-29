// Where sets come from (gem shop, chest bonus roll, staff grant), which items
// a set may name, and how sets and crafted copies trade and list.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import {
	ChemistryRecipeModel,
	InventoryItemModel,
	LedgerEntryModel,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { createListing } from "../market/listings";
import { addCopies, completeSet, startSet } from "./bench";
import type { ChemistryError } from "./errors";
import { findOrCreateSetDefinition } from "./recipes";
import { purchaseSet, rollSetRarity, staffGrantSet } from "./sources";
import { isAllowedTarget, searchTargets } from "./targets";
import {
	connectTestDb,
	disconnectTestDb,
	giveCopies,
	giveSet,
	makeItem,
	makeOwner,
	resetTestDb,
	settle,
} from "./test-helpers";

beforeAll(connectTestDb, 60_000);
afterAll(disconnectTestDb, 60_000);
beforeEach(resetTestDb);

async function expectCode(promise: Promise<unknown>, code: string) {
	const error = await promise.then(
		() => null,
		(e: unknown) => e
	);
	expect((error as ChemistryError | null)?.code).toBe(code);
}

describe("allowed targets", () => {
	const ok = {
		function: "",
		name: "Skull Charm",
		quality: "Rare",
		type: "Badge",
	};
	test("ordinary base items only", () => {
		expect(isAllowedTarget(ok)).toBe(true);
		expect(isAllowedTarget({ ...ok, parentId: "x" })).toBe(false);
		for (const quality of [
			"Holy",
			"Divine",
			"Grand",
			"Sacred",
			"Iconic",
			"Titanium",
		]) {
			expect(isAllowedTarget({ ...ok, quality })).toBe(false);
		}
		for (const type of [
			"Chest",
			"Chemistry Set",
			"Battle Pass",
			"Medal",
			"Custom Weapon",
			"Trash",
		]) {
			expect(isAllowedTarget({ ...ok, type })).toBe(false);
		}
		for (const fn of ["Item_Gift10", "Item_EXPPack", "Chest", "Item_Plus"]) {
			expect(isAllowedTarget({ ...ok, function: fn })).toBe(false);
		}
		expect(isAllowedTarget({ ...ok, name: "Dust" })).toBe(false);
	});

	test("no title the site hands out, in the rule and in the search", async () => {
		const title = {
			function: "35D6BE",
			name: "Title: EU Owner",
			quality: "Legendary",
			type: "Player Title",
		};
		expect(isAllowedTarget(title)).toBe(true);
		const titleKey = "leaderboard.region.eu";
		expect(isAllowedTarget({ ...title, titleKey })).toBe(false);
		await makeItem({ ...title, titleKey });
		const other = await makeItem({ ...title, name: "Title: EU Legend" });
		const found = await searchTargets("Title");
		expect(found.map((item) => item.name)).toEqual([other.name]);
	});

	test("no title or name tag that is only earned (#2019)", async () => {
		const tag = { function: "", quality: "Rare", type: "Limited Name Tag" };
		const off = { isGiftable: false, isMarketable: false, isTradable: false };
		const reward = await makeItem({ ...tag, ...off, name: "Rank A", price: 0 });
		const sold = await makeItem({ ...tag, ...off, name: "Rank B" });
		expect(isAllowedTarget(reward)).toBe(false);
		expect(isAllowedTarget(sold)).toBe(true);
		const found = await searchTargets("Rank");
		expect(found.map((item) => item.name)).toEqual([sold.name]);
		await expectCode(
			withTransaction((s) => findOrCreateSetDefinition(reward, "Holy", s)),
			"CHEMISTRY_TARGET_NOT_ALLOWED"
		);
	});

	test("a set for a disallowed item cannot be defined", async () => {
		const gift = await makeItem({ function: "Item_Gift5" });
		await expectCode(
			withTransaction((s) => findOrCreateSetDefinition(gift, "Holy", s)),
			"CHEMISTRY_TARGET_NOT_ALLOWED"
		);
	});

	test("one set definition per target and rarity, even when created concurrently", async () => {
		const target = await makeItem();
		await settle(
			Array.from({ length: 4 }, () =>
				withTransaction((s) => findOrCreateSetDefinition(target, "Grand", s))
			)
		);
		expect(await ChemistryRecipeModel.countDocuments()).toBe(1);
		const set = await StoreItemModel.findOne({ type: "Chemistry Set" }).lean();
		expect(set?.name).toBe(`Grand Chemistry Set: ${target.name}`);
		expect(set?.price).toBe(0);
		expect(set?.isTradable).toBe(true);
	});
});

describe("gem shop", () => {
	test("debits the configured gems once and grants a Holy set", async () => {
		const owner = await makeOwner(CHEMISTRY_RULES.shop.gems);
		const target = await makeItem();
		const res = await purchaseSet(owner, target._id);
		expect(res.gems).toBe(0);
		expect(res.set.rarity).toBe(CHEMISTRY_RULES.shop.rarity);
		expect(await LedgerEntryModel.countDocuments()).toBeGreaterThan(0);
		await expectCode(purchaseSet(owner, target._id), "INSUFFICIENT_FUNDS");
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("several sets are one charge, all or none (#1823)", async () => {
		const { gems } = CHEMISTRY_RULES.shop;
		const owner = await makeOwner(gems * 3);
		const target = await makeItem();
		await expectCode(purchaseSet(owner, target._id, 4), "INSUFFICIENT_FUNDS");
		expect(await InventoryItemModel.countDocuments()).toBe(0);
		const res = await purchaseSet(owner, target._id, 3);
		expect({ amount: res.amount, gems: res.gems }).toEqual({
			amount: 3,
			gems: 0,
		});
		expect(await InventoryItemModel.countDocuments()).toBe(3);
	});

	test("a set bought with new gems is on hold for 3 days (#483)", async () => {
		const { gems } = CHEMISTRY_RULES.shop;
		const owner = await makeOwner(gems * 2);
		const target = await makeItem();
		await purchaseSet(owner, target._id);
		await LedgerEntryModel.create({
			balanceAfter: gems,
			currency: "gems",
			delta: gems,
			reason: "exchange.buy",
			userId: owner.userId,
		});
		await purchaseSet(owner, target._id);
		const sets = await InventoryItemModel.find({ userId: owner.userId })
			.sort({ _id: 1 })
			.lean();
		expect(sets.map((set) => Boolean(set.heldUntil))).toEqual([false, true]);
	});

	test("racing purchases never overdraw", async () => {
		const owner = await makeOwner(CHEMISTRY_RULES.shop.gems);
		const target = await makeItem();
		const results = await settle([
			purchaseSet(owner, target._id),
			purchaseSet(owner, target._id),
		]);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		const profile = await ProfileModel.findOne({ userId: owner.userId }).lean();
		expect(profile?.gems).toBe(0);
		expect(await InventoryItemModel.countDocuments()).toBe(1);
	});

	test("a disallowed target costs nothing", async () => {
		const owner = await makeOwner(CHEMISTRY_RULES.shop.gems);
		const chest = await makeItem({ function: "Chest", type: "Chest" });
		await expectCode(
			purchaseSet(owner, chest._id),
			"CHEMISTRY_TARGET_NOT_ALLOWED"
		);
		const profile = await ProfileModel.findOne({ userId: owner.userId }).lean();
		expect(profile?.gems).toBe(CHEMISTRY_RULES.shop.gems);
	});
});

describe("chest bonus roll", () => {
	const chest = {
		function: "Chest",
		quality: CHEMISTRY_RULES.chestDrop.chestQuality,
	};
	const { perMillion } = CHEMISTRY_RULES.chestDrop;
	test("odds follow the rule table, rarest first, at most one set", () => {
		expect(rollSetRarity(chest, () => perMillion.Sacred - 1)).toBe("Sacred");
		expect(rollSetRarity(chest, () => perMillion.Grand - 1)).toBe("Grand");
		expect(rollSetRarity(chest, () => perMillion.Divine - 1)).toBe("Divine");
		expect(rollSetRarity(chest, () => perMillion.Holy - 1)).toBe("Holy");
		expect(rollSetRarity(chest, () => perMillion.Holy)).toBeNull();
	});

	test("only chests of the configured quality roll", () => {
		expect(rollSetRarity({ ...chest, quality: "Common" }, () => 0)).toBeNull();
		expect(
			rollSetRarity(
				{ function: "Chest_Halloween2017", quality: chest.quality },
				() => 0
			)
		).toBeNull();
	});

	test("rarer sets are rarer", () => {
		expect(perMillion.Holy).toBeGreaterThan(perMillion.Divine);
		expect(perMillion.Divine).toBeGreaterThan(perMillion.Grand);
		expect(perMillion.Grand).toBeGreaterThan(perMillion.Sacred);
	});
});

describe("staff grant", () => {
	test("grants a set, notifies and writes the audit log with the reason", async () => {
		const staff = {
			name: "Root",
			steamId: "76561197960265999",
			userId: (await makeOwner()).userId,
		};
		const player = await makeOwner();
		const target = await makeItem();
		const res = await staffGrantSet(
			staff,
			player,
			target._id,
			"Sacred",
			"event prize"
		);
		expect(res.set.type).toBe("Chemistry Set");
		expect(
			await InventoryItemModel.countDocuments({ userId: player.userId })
		).toBe(1);
		expect(await NotificationModel.countDocuments()).toBe(1);
		const log = await ServerLogModel.findOne().lean();
		expect(log?.message).toContain("reason: event prize");
	});
});

describe("trading and the market", () => {
	test("an unopened set lists within its rarity's reference cap", async () => {
		const owner = await makeOwner();
		const row = await giveSet(owner, await makeItem(), "Divine");
		const actor = { name: "P", steamId: owner.steamId, userId: owner.userId };
		const cap = CHEMISTRY_RULES.marketReferenceCents.Divine * 2;
		await expectCode(createListing(actor, row, cap + 1), "PRICE_TOO_HIGH");
		await createListing(actor, row, cap);
	});

	test("an active set is not an item: it cannot be listed", async () => {
		const owner = await makeOwner();
		const row = await giveSet(owner, await makeItem());
		await startSet(owner, row);
		const actor = { name: "P", steamId: owner.steamId, userId: owner.userId };
		await expectCode(createListing(actor, row, 100), "NOT_FOUND");
	});

	test("a crafted copy is capped by its base item's shop price", async () => {
		const owner = await makeOwner();
		const target = await makeItem({ price: 700 });
		const run = await startSet(owner, await giveSet(owner, target));
		const needed = CHEMISTRY_RULES.copiesNeeded.Holy;
		await giveCopies(owner, target._id, needed);
		await addCopies(owner, run.id, needed, false);
		const { inventoryId } = await completeSet(owner, run.id);
		const actor = { name: "P", steamId: owner.steamId, userId: owner.userId };
		await expectCode(createListing(actor, inventoryId, 1401), "PRICE_TOO_HIGH");
		await createListing(actor, inventoryId, 1400);
	});
});
