// The board of the contracts hub begins its reads with the request, for the
// contracts of the last one (./board-ahead.ts, #3182), and still shows what
// changed since.
// Run: cd apps/server && bun test src/services/progression/hub/board-ahead.test.ts
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import {
	ChallengeSetModel,
	ContractModel,
	ContractTaskModel,
	GameContractMetaModel,
	GameContractRewardModel,
	LawModuleModel,
	mongoose,
	PlayerContractModel,
	StoreItemModel,
} from "@hype/db";

import {
	jobBy,
	player,
	seedContract,
} from "../../../testing/contracts-hub-fixtures";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import { boardContracts, boardReads } from "./hub-runs";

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

const board = async () => {
	const { cards } = await boardContracts(null, new Date());
	return new Map(cards.map((card) => [card.name, card]));
};

/** A contract of a campaign pack, and a player job that pays an item. */
async function seedBoard() {
	const set = await ChallengeSetModel.create({
		categoryId: new mongoose.Types.ObjectId(),
		description: "",
		enabled: true,
		expiresAt: new Date(Date.now() + 86_400_000),
		image: "https://cdn.example.com/pack.png",
		name: "Pack",
		rewardRequirement: 0,
		unlockAt: new Date(Date.now() - 86_400_000),
	});
	const staff = await seedContract("Staff Job", { category: "job" });
	await ContractModel.updateOne(
		{ _id: staff.contractId },
		{ $set: { campaignSetId: set._id } }
	);
	const paid = await seedContract("Player Job", {});
	await ContractModel.updateOne(
		{ _id: paid.contractId },
		{ $set: { kind: "player" } }
	);
	await jobBy(await player(), paid.contractId, {
		itemRewards: [{ itemId: paid.itemId, quantity: 2 }],
	});
	return { paid, set, staff };
}

describe("the board's reads", () => {
	test("all begin with the request, and show what changed since", async () => {
		const { paid, set, staff } = await seedBoard();
		const before = await board();
		expect(before.get("Staff Job")).toMatchObject({
			campaign: { image: "https://cdn.example.com/pack.png", name: "Pack" },
			level: 3,
		});
		expect(before.get("Player Job")?.rewards).toHaveLength(2);

		const reads = {
			campaigns: spyOn(ChallengeSetModel, "aggregate"),
			contracts: spyOn(ContractModel, "find"),
			credits: spyOn(StoreItemModel, "findOne"),
			items: spyOn(StoreItemModel, "find"),
			jobs: spyOn(PlayerContractModel, "find"),
			metas: spyOn(GameContractMetaModel, "find"),
			modules: spyOn(LawModuleModel, "find"),
			rewards: spyOn(GameContractRewardModel, "find"),
			tasks: spyOn(ContractTaskModel, "find"),
		};
		const times = () =>
			Object.fromEntries(
				Object.entries(reads).map(([name, spy]) => [
					name,
					spy.mock.calls.length,
				])
			);
		const now = new Date();
		const begun = boardReads(null, now);
		// Before any answer is there. The items are those of the staff contracts
		// and those of the player jobs.
		const atOnce = times();
		const { cards } = await boardContracts(null, now, undefined, begun);
		const inAll = times();
		for (const spy of Object.values(reads)) {
			spy.mockRestore();
		}
		expect(atOnce).toEqual({
			campaigns: 1,
			contracts: 1,
			credits: 1,
			items: 2,
			jobs: 1,
			metas: 1,
			modules: 1,
			rewards: 1,
			tasks: 1,
		});
		expect(inAll).toEqual(atOnce);
		expect(cards).toEqual([...before.values()]);

		const { contractId } = staff;
		await Promise.all([
			ChallengeSetModel.updateOne({ _id: set._id }, { $set: { name: "New" } }),
			ContractTaskModel.updateOne({ contractId }, { $set: { goal: 9 } }),
			GameContractMetaModel.updateOne({ contractId }, { $set: { level: 7 } }),
			GameContractRewardModel.updateMany(
				{ contractId, itemId: staff.itemId },
				{ $set: { quantity: 4 } }
			),
			PlayerContractModel.updateOne(
				{ contractId: paid.contractId },
				{ $set: { rewardCents: 900 } }
			),
			seedContract("Fresh Job", { category: "job" }),
		]);
		const after = await board();
		expect([...after.keys()].sort()).toEqual([
			"Fresh Job",
			"Player Job",
			"Staff Job",
		]);
		expect(after.get("Staff Job")).toMatchObject({
			campaign: { name: "New" },
			level: 7,
			tasks: [{ goal: 9 }],
		});
		expect(after.get("Staff Job")?.rewards).toContainEqual(
			expect.objectContaining({ amount: 4, kind: "item" })
		);
		expect(after.get("Player Job")?.rewards).toContainEqual({
			amount: 900,
			kind: "credits",
		});
		expect(after.get("Fresh Job")?.rewards).toHaveLength(2);

		await Promise.all([
			ContractModel.updateOne(
				{ _id: contractId },
				{ $set: { enabled: false } }
			),
			PlayerContractModel.updateOne(
				{ contractId: paid.contractId },
				{ $set: { status: "cancelled" } }
			),
		]);
		expect([...(await board()).keys()]).toEqual(["Fresh Job"]);
	});
});
