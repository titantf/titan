// bun test apps/server/src/services/stats/richest-leaderboard.test.ts
// The Richest board (#107): the `!networth` figure (credits plus the store
// value of the items owned), most first, private players left out.
import { describe, expect, spyOn, test } from "bun:test";
import { InventoryItemModel, ProfileModel, StoreItemModel } from "@hype/db";

import { netWorth } from "../game/economy/reads";
import {
	allItemValues,
	byNetWorth,
	computeRichest,
	RICHEST_REFRESH_MS,
	RICHEST_ROWS,
	readRichest,
	refreshRichest,
} from "./richest-leaderboard";
import {
	makeProfile,
	ObjectId,
	seed,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

const HAT = new ObjectId();
const KEY = new ObjectId();
const FREE = new ObjectId();

async function seedStore() {
	await seed(StoreItemModel, [
		{ _id: HAT, name: "Hat", price: 1500 },
		{ _id: KEY, name: "Key", price: 250 },
		{ _id: FREE, name: "Free", price: 0 },
	]);
}

async function give(
	userId: InstanceType<typeof ObjectId>,
	itemId: InstanceType<typeof ObjectId>,
	quantity: number
) {
	await seed(InventoryItemModel, [{ itemId, quantity, userId }]);
}

describe("richest", () => {
	test("orders by net worth, then the lower SteamID", () => {
		const rows = [
			{ steamId: "b", totalCents: 10 },
			{ steamId: "c", totalCents: 30 },
			{ steamId: "a", totalCents: 10 },
		].sort(byNetWorth);
		expect(rows.map((r) => r.steamId)).toEqual(["c", "a", "b"]);
	});

	test("net worth is credits plus items, the same as !networth", async () => {
		await seedStore();
		const cash = await makeProfile({ credits: 100_000, name: "cash" });
		const hats = await makeProfile({ credits: 10, name: "hats" });
		const both = await makeProfile({ credits: 5000, name: "both" });
		const broke = await makeProfile({ credits: 0, name: "broke" });
		await give(hats.userId, HAT, 40);
		await give(hats.userId, FREE, 100);
		await give(both.userId, KEY, 2);
		await give(both.userId, KEY, 3);

		const board = await computeRichest();
		expect(board.items.map((r) => r.player.name)).toEqual([
			"cash",
			"hats",
			"both",
		]);
		expect(board.items.map((r) => r.rank)).toEqual([1, 2, 3]);
		const [, hatRow, bothRow] = board.items;
		expect(hatRow).toMatchObject({
			creditsCents: 10,
			itemsCents: 60_000,
			totalCents: 60_010,
		});
		expect(bothRow?.itemsCents).toBe(1250);
		const worths = await Promise.all(
			board.items.map((row) => netWorth(row.player.steamId))
		);
		expect(board.items.map((row) => row.totalCents)).toEqual(
			worths.map((worth) => worth?.totalCents ?? -1)
		);
		expect(board.items.some((r) => r.player.steamId === broke.steamId)).toBe(
			false
		);
		expect(Number.isNaN(Date.parse(board.computedAt))).toBe(false);
		expect(cash.steamId).toBe(board.items[0]?.player.steamId ?? "");
	});

	test("leaves out private profiles and private inventories", async () => {
		await seedStore();
		await makeProfile({ credits: 900, name: "open" });
		await makeProfile({
			credits: 9000,
			name: "hidden",
			settings: { privateProfile: true },
		});
		const vault = await makeProfile({
			credits: 1,
			name: "vault",
			settings: { privateInventory: true },
		});
		await give(vault.userId, HAT, 10);

		const board = await computeRichest();
		expect(board.items.map((r) => r.player.name)).toEqual(["open"]);
	});

	test("item value adds up every row of every priced item", async () => {
		await seedStore();
		const hats = await makeProfile({ credits: 0, name: "hats" });
		const keys = await makeProfile({ credits: 0, name: "keys" });
		await give(hats.userId, HAT, 2);
		await give(hats.userId, HAT, 1);
		await give(hats.userId, KEY, 4);
		await give(hats.userId, FREE, 50);
		await give(keys.userId, KEY, 1);

		const values = await allItemValues();
		expect(values.get(String(hats.userId))).toBe(3 * 1500 + 4 * 250);
		expect(values.get(String(keys.userId))).toBe(250);
		expect(values.size).toBe(2);
	});

	test("an item the store no longer knows is worth nothing", async () => {
		await seedStore();
		const hats = await makeProfile({ credits: 5, name: "hats" });
		await give(hats.userId, HAT, 2);
		await give(hats.userId, new ObjectId(), 9);
		const items = spyOn(InventoryItemModel, "aggregate");
		try {
			expect(await netWorth(hats.steamId)).toMatchObject({
				creditsCents: 5,
				itemsCents: 3000,
				totalCents: 3005,
			});
			// The prices are read on their own, not joined to the inventory.
			expect(JSON.stringify(items.mock.calls)).not.toContain("$lookup");
		} finally {
			items.mockRestore();
		}
	});

	test("skips inventory rows with no user or a user id that is not an ObjectId", async () => {
		await seedStore();
		const hats = await makeProfile({ credits: 0, name: "hats" });
		await give(hats.userId, HAT, 1);
		await seed(InventoryItemModel, [
			{ itemId: HAT, quantity: 5 },
			{ itemId: HAT, quantity: 5, userId: null },
			{ itemId: HAT, quantity: 5, userId: "76561198000000000" },
		]);

		const values = await allItemValues();
		expect([...values.keys()]).toEqual([String(hats.userId)]);
		const board = await computeRichest();
		expect(board.items.map((r) => r.totalCents)).toEqual([1500]);
	});

	test("the job stores the board and works it out again after an hour", async () => {
		await seedStore();
		const now = new Date("2026-12-20T15:00:00.000Z");
		expect(await readRichest(now)).toEqual({
			computedAt: now.toISOString(),
			items: [],
		});
		await makeProfile({ credits: 700, name: "saver" });

		expect(await refreshRichest(now)).toMatchObject({
			refreshed: true,
			rows: 1,
		});
		const stored = await readRichest(now);
		expect(stored.computedAt).toBe(now.toISOString());
		expect(stored.items.map((r) => r.player.name)).toEqual(["saver"]);

		await makeProfile({ credits: 900, name: "late" });
		const soon = new Date(now.getTime() + RICHEST_REFRESH_MS - 1);
		expect((await refreshRichest(soon)).refreshed).toBe(false);
		expect((await readRichest(soon)).items).toHaveLength(1);

		const later = new Date(now.getTime() + RICHEST_REFRESH_MS);
		expect((await refreshRichest(later)).refreshed).toBe(true);
		const names = (await readRichest(later)).items.map((r) => r.player.name);
		expect(names).toEqual(["late", "saver"]);
	});

	test("a player who hides after the job leaves the stored board at once", async () => {
		await seedStore();
		const now = new Date("2026-12-20T15:00:00.000Z");
		const players: Awaited<ReturnType<typeof makeProfile>>[] = [];
		for (let i = 0; i < RICHEST_ROWS + 2; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one player at a time
			const player = await makeProfile({ credits: 9000 - i, name: `p${i}` });
			players.push(player);
		}
		await refreshRichest(now);
		expect((await readRichest(now)).items).toHaveLength(RICHEST_ROWS);

		await ProfileModel.updateOne(
			{ userId: players[0]?.userId },
			{ $set: { "settings.privateInventory": true } }
		);
		await ProfileModel.updateOne(
			{ userId: players[2]?.userId },
			{ $set: { "settings.privateProfile": true } }
		);
		const { items } = await readRichest(now);
		// The spare rows move up, and the places have no gap.
		expect(items).toHaveLength(RICHEST_ROWS);
		expect(items.slice(0, 2).map((r) => r.player.name)).toEqual(["p1", "p3"]);
		expect(items.map((r) => r.rank)).toEqual(items.map((_, i) => i + 1));
	});
});
