// One author pays a player 3 times in 7 days. The accept and the board count
// the runs the player holds too: a 4th one would be finished for nothing.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	ContractRunModel,
	type mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import { boardJobLocks } from "./board";
import { createPlayerContract } from "./create";
import { takeBlockers } from "./game";
import { approveContract } from "./review";
import { DAY, design, makeProfile, STAFF, seedLaw } from "./test-helpers";

setDefaultTimeout(60_000);

type Id = mongoose.Types.ObjectId;
type Player = Awaited<ReturnType<typeof makeProfile>>;

beforeAll(async () => {
	await setupGameTests([
		"ContractOffer",
		"ContractRun",
		"PlayerContract",
		"PlayerContractAuthor",
		"PlayerContractPayout",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await seedLaw();
});

async function liveJob(authorId: Id, name: string) {
	const { contract } = await createPlayerContract(
		String(authorId),
		design({ name })
	);
	await approveContract(contract.id, STAFF, "Looks fine");
	const pc = await PlayerContractModel.findById(contract.id).lean();
	if (!pc) {
		throw new Error("no contract");
	}
	return pc;
}

const payout = (authorId: Id, player: Player) => ({
	authorId,
	cents: 100,
	completerId: player.userId,
	completerSteamId: player.steamId,
	paidAt: new Date(Date.now() - DAY),
	playerContractId: new PlayerContractModel()._id,
	runId: new ContractRunModel()._id,
});

describe("the payout limit of one author", () => {
	test("a held run counts until it is dropped; runs of other players do not", async () => {
		const author = await makeProfile({ credits: 100_000 });
		const player = await makeProfile();
		const other = await makeProfile();
		const first = await liveJob(author.userId, "First Practice");
		const second = await liveJob(author.userId, "Second Practice");
		await PlayerContractPayoutModel.insertMany([
			payout(author.userId, player),
			payout(author.userId, player),
			payout(author.userId, other),
			payout(author.userId, other),
		]);
		const codeOf = async (who: Player) =>
			(await takeBlockers(second, who, new Date())).code;
		const lockOf = async (who: Player) =>
			(await boardJobLocks([second.contractId], who.userId, new Date())).get(
				String(second.contractId)
			);
		expect(await codeOf(player)).toBe("");
		expect(await lockOf(player)).toBeNull();

		const run = await ContractRunModel.create({
			acceptedAt: new Date(),
			contractId: first.contractId,
			status: "active",
			userId: player.userId,
		});
		for (const status of ["active", "complete"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one status after the other
			await ContractRunModel.updateOne({ _id: run._id }, { $set: { status } });
			expect(await codeOf(player)).toBe("AUTHOR_PAYOUT_LIMIT");
			expect(await lockOf(player)).toContain("The ones you hold");
		}
		expect(await codeOf(other)).toBe("");
		expect(await lockOf(other)).toBeNull();

		await ContractRunModel.updateOne(
			{ _id: run._id },
			{ $set: { status: "abandoned" } }
		);
		expect(await codeOf(player)).toBe("");
		expect(await lockOf(player)).toBeNull();
	});
});
