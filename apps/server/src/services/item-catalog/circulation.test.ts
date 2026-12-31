// The copies of an item (#1459): counting them walks every holder, up to 3 s
// for a common item, so its page and its card share one count, and nobody
// waits for the next one.
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	spyOn,
	test,
} from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";
import { InventoryItemModel, mongoose } from "@hype/db";

import { ITEM_NUMBERS_CACHE_PREFIX } from "../commerce/item-sales";
import { makeItem, setupTestDb } from "../commerce/test-helpers";
import { clearCache } from "../stats/cache";
import { catalogDetail, catalogNumbers } from "./index";

setupTestDb("item-circulation");

const { ObjectId } = mongoose.Types;
/** In minutes: past the one a count is new, inside the hour it may answer. */
const AGES = [2, 45];
const MINUTE_MS = 60_000;

const give = (itemId: string, copies: number) => {
	const userId = new ObjectId();
	return InventoryItemModel.insertMany(
		Array.from({ length: copies }, () => ({
			itemId,
			steamId: "76561198000000001",
			userId,
		}))
	);
};

/** The copies the card shows as soon as they are no longer `old`. */
async function copiesOnceNot(
	old: number,
	id: string,
	tries = 100
): Promise<number | undefined> {
	const copies = (await catalogNumbers(id))?.circulation.copies;
	if (copies !== old || tries === 0) {
		return copies;
	}
	await sleep(20);
	return copiesOnceNot(old, id, tries - 1);
}

beforeEach(() => {
	clearCache("items:catalog:");
	clearCache(ITEM_NUMBERS_CACHE_PREFIX);
});

afterEach(() => {
	setSystemTime();
});

describe("copies of an item", () => {
	test("its page and its card count them once", async () => {
		const id = await makeItem({ name: "Common Hat" });
		await give(id, 3);
		await give(id, 1);
		const reads = spyOn(InventoryItemModel, "aggregate");
		try {
			const [detail, numbers] = await Promise.all([
				catalogDetail(id),
				catalogNumbers(id),
			]);
			expect(detail?.circulation).toEqual({ copies: 4, owners: 2 });
			expect(numbers?.circulation).toEqual({ copies: 4, owners: 2 });
			const counts = reads.mock.calls.filter(([pipeline]) =>
				JSON.stringify(pipeline).includes(id)
			);
			expect(counts).toHaveLength(1);
		} finally {
			reads.mockRestore();
		}
	});

	test.each(AGES)("a count %i minutes old answers for now", async (age) => {
		const id = await makeItem({ name: "Busy Hat" });
		await give(id, 1);
		expect((await catalogNumbers(id))?.circulation.copies).toBe(1);
		await give(id, 1);
		setSystemTime(new Date(Date.now() + age * MINUTE_MS));
		expect((await catalogNumbers(id))?.circulation.copies).toBe(1);
		// That visit started the next count.
		expect(await copiesOnceNot(1, id)).toBe(2);
	});

	test("an item nobody sells or owns says so", async () => {
		const id = await makeItem({ name: "Lonely Hat" });
		const detail = await catalogDetail(id);
		expect(detail?.circulation).toEqual({ copies: 0, owners: 0 });
		expect(detail?.item.market).toEqual({ listed: 0, lowest: null });
	});
});
