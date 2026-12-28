// "Strongest Pets First" in the inventory (#3611).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/inventory/strongest-pets.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import { InventoryItemModel } from "@hype/db";

import { clearCache } from "../stats/cache";
import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { oid } from "./owned-counts";
import { givePet } from "./pets/testing";
import { type ListInventoryInput, listInventory } from "./queries";
import { STRONGEST_PETS } from "./strongest-pets";

setupInventoryDatabase();

let ids: { hat: string; middle: string; strong: string; weak: string };

const list = (input: Partial<ListInventoryInput> = {}) => {
	const { userId } = currentOwner();
	return listInventory(
		userId,
		{
			facets: true,
			limit: 50,
			mode: "inspect",
			order: STRONGEST_PETS,
			page: 1,
			...input,
		},
		{ id: String(userId) }
	);
};

const idsOf = ({ items }: Awaited<ReturnType<typeof list>>) =>
	items.map(({ id }) => id);

beforeEach(async () => {
	clearCache();
	const { steamId, userId } = currentOwner();
	const owner = { name: "Owner", steamId, userId: oid(userId) };
	const hat = await makeItem({ name: "A Hat", type: "Hat" });
	const plain = await InventoryItemModel.create({
		itemId: hat._id,
		steamId,
		userId,
	});
	ids = {
		hat: String(plain._id),
		// The strongest is neither the first nor the last one made.
		middle: (await givePet(owner, { xp: 600 })).id,
		strong: (await givePet(owner, { species: 2, xp: 3000 })).id,
		weak: (await givePet(owner, { xp: 0 })).id,
	};
});

describe("the strongest pets first", () => {
	test("lists every pet by its strength, then the other items", async () => {
		const all = await list();
		expect(idsOf(all)).toEqual([ids.strong, ids.middle, ids.weak, ids.hat]);
		expect(all.total).toBe(4);
	});

	test("goes on over the pages without a gap", async () => {
		const pages = await Promise.all(
			[1, 2, 3, 4].map((page) => list({ limit: 1, page }))
		);
		expect(pages.flatMap(idsOf)).toEqual([
			ids.strong,
			ids.middle,
			ids.weak,
			ids.hat,
		]);
		expect(idsOf(await list({ limit: 2, page: 2 }))).toEqual([
			ids.weak,
			ids.hat,
		]);
		expect(pages[0]?.pages).toBe(4);
	});

	test("grouped: the item with the strongest copy is first", async () => {
		const grouped = await list({ mode: "group" });
		expect(grouped.items.map(({ count, type }) => [type, count])).toEqual([
			["Pet", 1],
			["Pet", 2],
			["Hat", 1],
		]);
	});

	test("a list without pets is by name, and other orders are as they were", async () => {
		expect(idsOf(await list({ category: "Hat" }))).toEqual([ids.hat]);
		expect(idsOf(await list({ order: 4 }))).toEqual([
			ids.hat,
			ids.middle,
			ids.strong,
			ids.weak,
		]);
	});
});
