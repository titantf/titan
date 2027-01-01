// The reads behind the board of the contracts hub (#1459): the cards of all
// contracts together ask the store and the law modules once.
// Run: cd apps/server && bun test src/services/progression/hub/hub-runs.test.ts
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import {
	ContractModel,
	LawModuleModel,
	mongoose,
	PlayerContractModel,
	StoreItemModel,
} from "@hype/db";

import { seedContract } from "../../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { boardContracts } from "./hub-runs";

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("boardContracts", () => {
	test("reads the store and the law modules once, with pictures and rules", async () => {
		await seedContract("Street Sweeper", { category: "job" });
		await seedContract("Alley Cleaner", { category: "job" });
		// Later requests begin with the contracts of the last one (./board-ahead.ts).
		await boardContracts(null, new Date());
		const items = spyOn(StoreItemModel, "find");
		const modules = spyOn(LawModuleModel, "find");
		const { cards } = await boardContracts(null, new Date());
		const reads = [items.mock.calls.length, modules.mock.calls.length];
		items.mockRestore();
		modules.mockRestore();
		expect(reads).toEqual([1, 1]);

		expect(cards.map((c) => c.name).sort()).toEqual([
			"Alley Cleaner",
			"Street Sweeper",
		]);
		for (const card of cards) {
			expect(card.rewards).toContainEqual({
				amount: 1,
				item: {
					id: expect.any(String),
					image: "images/items/tag.png",
					name: "Name Tag",
					quality: "Rare",
				},
				kind: "item",
			});
			expect(card.tasks[0]?.rule).toMatchObject({
				module: "kill",
				moduleDescription: "Kill a player",
			});
		}
	});

	test("reads what player jobs pay once for all of them (#3182)", async () => {
		const pays = new Map([
			["Paid Job", 2000],
			["Odd Job", 500],
			["Item Job", 0],
		]);
		for (const [name, rewardCents] of pays) {
			// biome-ignore lint/performance/noAwaitInLoops: the seeds share their items
			const { contractId, itemId } = await seedContract(name, {});
			await ContractModel.updateOne(
				{ _id: contractId },
				{ $set: { kind: "player" } }
			);
			await PlayerContractModel.create({
				authorId: new mongoose.Types.ObjectId(),
				authorSteamId: "76561198000004321",
				contractId,
				durationDays: 7,
				endsAt: new Date(Date.now() + 86_400_000),
				escrowCents: rewardCents,
				feeCents: 0,
				itemRewards: [{ itemId, quantity: 2 }],
				name,
				poolCents: rewardCents,
				rewardCents,
				runLimitHours: 24,
				slots: 1,
				status: "live",
			});
		}
		await boardContracts(null, new Date());
		const items = spyOn(StoreItemModel, "find");
		const credits = spyOn(StoreItemModel, "findOne");
		const { cards } = await boardContracts(null, new Date());
		const reads = [items.mock.calls.length, credits.mock.calls.length];
		items.mockRestore();
		credits.mockRestore();
		// The staff contracts' items and the jobs' items; the credits item once.
		expect(reads).toEqual([2, 1]);

		const tag = {
			amount: 2,
			item: {
				id: expect.any(String),
				image: "images/items/tag.png",
				name: "Name Tag",
				quality: "Rare",
			},
			kind: "item",
		};
		for (const [name, amount] of pays) {
			expect(cards.find((c) => c.name === name)).toMatchObject({
				lockedReason: null,
				rewards: amount > 0 ? [{ amount, kind: "credits" }, tag] : [tag],
			});
		}
	});
});
