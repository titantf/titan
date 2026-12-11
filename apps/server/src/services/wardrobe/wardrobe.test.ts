// Wardrobe unlocks: exact spend with the item named in the ledger, owned items
// never charged twice, insufficient credits write nothing, concurrent unlocks
// of one item spend once, idempotent replays, and the goal pin.
import { describe, expect, test } from "bun:test";
import { priceCents, WARDROBE } from "@hype/contracts/wardrobe";
import {
	LedgerEntryModel,
	WardrobeGoalModel,
	WardrobeUnlockModel,
} from "@hype/db";

import {
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../commerce/test-helpers";
import {
	getGoal,
	getWardrobe,
	setGoal,
	unlockItem,
	unlockReason,
} from "./wardrobe";

setupTestDb("wardrobe");

const key = () => crypto.randomUUID();
const STANCE = "stance-1"; // 3 h = 1800 cents
const UNUSUAL = "unusual-burning-flames"; // 60 h = 36000 cents

describe("unlock", () => {
	test("spends exactly the price, owns the item and names it in the ledger", async () => {
		const userId = await makeUser({ credits: 5000 });
		const res = await unlockItem(userId, STANCE, key());
		expect(res).toMatchObject({
			credits: 3200,
			itemId: STANCE,
			priceCents: 1800,
			replayed: false,
		});
		expect((await profileOf(userId))?.credits).toBe(3200);
		const rows = await WardrobeUnlockModel.find({ userId }).lean();
		expect(rows.map((r) => [r.itemId, r.priceCents])).toEqual([[STANCE, 1800]]);
		const ledger = await LedgerEntryModel.find({ userId }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]).toMatchObject({
			currency: "credits",
			delta: -1800,
			reason: "wardrobe.unlock:stance-1",
			refId: res.unlockId,
			refType: "WardrobeUnlock",
		});
		expect((await getWardrobe(userId)).owned).toEqual([STANCE]);
	});

	test("every catalogue price is hours times the credit rate", async () => {
		const userId = await makeUser({ credits: 1_000_000 });
		for (const item of WARDROBE) {
			// biome-ignore lint/performance/noAwaitInLoops: one balance, checked after each unlock
			const before = (await profileOf(userId))?.credits ?? 0;
			await unlockItem(userId, item.id, key());
			expect(before - ((await profileOf(userId))?.credits ?? 0)).toBe(
				priceCents(item)
			);
		}
		expect((await getWardrobe(userId)).owned).toEqual(
			WARDROBE.map((i) => i.id)
		);
	});

	test("a second unlock of an owned item answers ALREADY_OWNED and spends nothing", async () => {
		const userId = await makeUser({ credits: 5000 });
		await unlockItem(userId, STANCE, key());
		await expect(unlockItem(userId, STANCE, key())).rejects.toMatchObject({
			code: "ALREADY_OWNED",
			status: 409,
		});
		expect((await profileOf(userId))?.credits).toBe(3200);
		expect(await WardrobeUnlockModel.countDocuments({ userId })).toBe(1);
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(1);
	});

	test("a retry with the same request id replays the unlock", async () => {
		const userId = await makeUser({ credits: 5000 });
		const k = key();
		const first = await unlockItem(userId, STANCE, k);
		const again = await unlockItem(userId, STANCE, k);
		expect(again).toMatchObject({
			credits: 3200,
			replayed: true,
			unlockId: first.unlockId,
		});
		expect((await profileOf(userId))?.credits).toBe(3200);
	});

	test("insufficient credits spend nothing and write nothing", async () => {
		const userId = await makeUser({ credits: 1799 });
		await expect(unlockItem(userId, STANCE, key())).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
		});
		expect((await profileOf(userId))?.credits).toBe(1799);
		expect(await WardrobeUnlockModel.countDocuments({ userId })).toBe(0);
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
	});

	test("two concurrent unlocks of the same item spend once", async () => {
		const userId = await makeUser({ credits: 100_000 });
		const { ok, failed } = await race(2, () =>
			unlockItem(userId, UNUSUAL, key())
		);
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(1);
		expect(failed[0]).toMatchObject({ code: "ALREADY_OWNED" });
		expect((await profileOf(userId))?.credits).toBe(100_000 - 36_000);
		expect(await WardrobeUnlockModel.countDocuments({ userId })).toBe(1);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: unlockReason(UNUSUAL),
				userId,
			})
		).toBe(1);
	});

	test("many concurrent unlocks of one item still spend once", async () => {
		const userId = await makeUser({ credits: 100_000 });
		const { ok } = await race(8, () => unlockItem(userId, STANCE, key()));
		expect(ok).toHaveLength(1);
		expect((await profileOf(userId))?.credits).toBe(100_000 - 1800);
	});

	test("the same request sent twice at once spends once", async () => {
		const userId = await makeUser({ credits: 5000 });
		const k = key();
		const { ok } = await race(2, () => unlockItem(userId, STANCE, k));
		expect(ok.map((r) => r.replayed).sort()).toEqual([false, true]);
		expect((await profileOf(userId))?.credits).toBe(3200);
	});

	test("an unknown item is ITEM_NOT_FOUND and spends nothing", async () => {
		const userId = await makeUser({ credits: 5000 });
		await expect(unlockItem(userId, "stance-99", key())).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
			status: 404,
		});
		expect((await profileOf(userId))?.credits).toBe(5000);
	});
});

describe("catalogue and goal", () => {
	test("signed out: the catalogue only", async () => {
		const res = await getWardrobe(null);
		expect(res.owned).toBeNull();
		expect(res.goal).toBeNull();
		expect(res.creditCentsPerHour).toBe(600);
		expect(res.items.map((i) => i.id)).toEqual(WARDROBE.map((i) => i.id));
		expect(res.items.find((i) => i.id === UNUSUAL)).toMatchObject({
			hours: 60,
			kind: "unusual",
			priceCents: 36_000,
		});
	});

	test("pin, replace and clear the goal; unknown items are refused", async () => {
		const userId = await makeUser();
		expect(await getGoal(userId)).toBeNull();
		expect(await setGoal(userId, UNUSUAL)).toEqual({ itemId: UNUSUAL });
		expect(await setGoal(userId, STANCE)).toEqual({ itemId: STANCE });
		expect((await getWardrobe(userId)).goal).toBe(STANCE);
		expect(await WardrobeGoalModel.countDocuments({ userId })).toBe(1);
		await expect(setGoal(userId, "nope")).rejects.toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
		expect(await getGoal(userId)).toBe(STANCE);
		expect(await setGoal(userId, null)).toEqual({ itemId: null });
		expect(await getGoal(userId)).toBeNull();
	});

	test("unlocking the pinned goal clears it", async () => {
		const userId = await makeUser({ credits: 5000 });
		await setGoal(userId, STANCE);
		await unlockItem(userId, STANCE, key());
		expect(await getGoal(userId)).toBeNull();
	});
});
