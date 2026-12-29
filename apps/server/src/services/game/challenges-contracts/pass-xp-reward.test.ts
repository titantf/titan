// A contract whose reward is more battle pass XP than one grant allows
// (`BATTLEPASS.maxGrant`): the turn-in pays all of it.
import { describe, expect, test } from "bun:test";

import {
	BattlepassProgressModel,
	BattlepassRewardModel,
	CampaignModel,
	ContractModel,
	ContractRunModel,
	GameContractRewardModel,
} from "@hype/db";
import { BATTLEPASS } from "@hype/game-contract";

import {
	A,
	DAY,
	emit,
	items,
	join,
	seedStore,
	setupSuite,
} from "./challenges-contracts.fixtures";

setupSuite();

const AMOUNT = BATTLEPASS.maxGrant * 2 + 500;

/** A finished contract that pays AMOUNT pass XP and an item, and a running pass. */
async function seed(passLevels: number) {
	const userId = await join(A);
	const store = await seedStore();
	const contract = await ContractModel.create({
		description: "Pays a lot of pass XP",
		enabled: true,
		name: "Pass Rush",
	});
	await GameContractRewardModel.insertMany([
		{ contractId: contract._id, itemId: store.get(3226), quantity: AMOUNT },
		{ contractId: contract._id, itemId: store.get(5000), quantity: 1 },
	]);
	const pass = await CampaignModel.create({
		enabled: true,
		endsAt: new Date(Date.now() + 30 * DAY),
		name: "Season 9",
		slug: "season-9",
		startsAt: new Date(Date.now() - DAY),
	});
	await BattlepassRewardModel.insertMany(
		Array.from({ length: passLevels }, (_, i) => ({
			campaignId: pass._id,
			itemId: store.get(5000),
			level: i + 1,
		}))
	);
	const run = await ContractRunModel.create({
		acceptedAt: new Date(Date.now() - 60_000),
		completedAt: new Date(),
		contractId: contract._id,
		status: "complete",
		steamId: A,
		userId,
	});
	return { runId: String(run._id), userId };
}

describe("a contract that pays more pass XP than one grant allows", () => {
	test("the turn-in pays all of it, and the other rewards", async () => {
		const { runId, userId } = await seed(50);
		const { result } = await emit("contracts.turnIn", A, { runId }, true);
		expect(result?.status).toBe("applied");
		const progress = await BattlepassProgressModel.findOne({ userId }).lean();
		expect(progress?.level).toBe(AMOUNT / BATTLEPASS.xpPerLevel);
		expect(progress?.xp).toBe(0);
		// One item per level reached, and the one of the contract.
		expect(await items(A)).toBe(AMOUNT / BATTLEPASS.xpPerLevel + 1);
		expect((await ContractRunModel.findById(runId).lean())?.status).toBe(
			"rewarded"
		);
	});

	test("a pass that gets full on the way pays each level once", async () => {
		const { runId, userId } = await seed(3);
		const { result } = await emit("contracts.turnIn", A, { runId }, true);
		expect(result?.status).toBe("applied");
		const progress = await BattlepassProgressModel.findOne({ userId }).lean();
		expect(progress?.level).toBe(3);
		expect(progress?.xp).toBe(BATTLEPASS.xpPerLevel);
		expect(await items(A)).toBe(4);
	});
});
