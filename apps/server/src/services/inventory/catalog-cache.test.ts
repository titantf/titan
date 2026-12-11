// The in-process StoreItem catalog: unknown ids reload it once (new
// definitions show up at once), ids still unknown after that reload (orphaned
// copies) do not reload it again on every inventory page view.
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";

import { mongoose, StoreItemModel } from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { invalidateStoreCatalog, storeCatalog } from "./catalog-cache";

const DB_URL = process.env.INVENTORY_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

const newItem = async (name: string) => {
	const [doc] = await StoreItemModel.create([
		{ name, price: 100, quality: "Common", type: "Trail" },
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	return String(doc._id);
};

beforeAll(async () => {
	// No index builds: they would run in the background and recreate the
	// collections after afterAll's drop.
	await mongoose.connect(DB_URL, { autoIndex: false });
	await resetTestDatabase();
	await newItem("Existing");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("storeCatalog", () => {
	test("a definition created after the copy was loaded shows up at once", async () => {
		invalidateStoreCatalog();
		await storeCatalog();
		const id = await newItem("Fresh");
		const catalog = await storeCatalog([id]);
		expect(catalog.get(id)?.name).toBe("Fresh");
	});

	test("an orphaned id reloads the catalog once, not on every lookup", async () => {
		invalidateStoreCatalog();
		await storeCatalog();
		const orphan = String(new mongoose.Types.ObjectId());
		const find = spyOn(StoreItemModel, "find");
		try {
			for (let i = 0; i < 5; i += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: one page view after another
				const catalog = await storeCatalog([orphan]);
				expect(catalog.has(orphan)).toBe(false);
			}
			expect(find).toHaveBeenCalledTimes(1);
		} finally {
			find.mockRestore();
		}
	});

	test("concurrent lookups of unknown ids share one reload", async () => {
		invalidateStoreCatalog();
		await storeCatalog();
		const orphan = String(new mongoose.Types.ObjectId());
		const find = spyOn(StoreItemModel, "find");
		try {
			await Promise.all(
				Array.from({ length: 10 }, () => storeCatalog([orphan]))
			);
			expect(find.mock.calls.length).toBeLessThanOrEqual(2);
		} finally {
			find.mockRestore();
		}
	});

	test("a lookup during an older in-flight load still sees a new definition", async () => {
		invalidateStoreCatalog();
		await storeCatalog();
		// Start a load (TTL expiry) before the definition exists…
		invalidateStoreCatalog();
		const older = storeCatalog();
		const id = await newItem("Late");
		// …the copy loaded by `older` may not have it; this lookup must.
		const catalog = await storeCatalog([id]);
		await older;
		expect(catalog.get(id)?.name).toBe("Late");
	});
});
