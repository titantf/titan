// game-contracts-overdue on the delayed job queue: an open contract run is
// armed for its deadline plus the overdue grace, and the queued run, the
// backstop cron tick and a lock-less run firing together charge the overdue
// fee exactly once.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { RANK_DEFAULTS } from "@hype/contracts/contract-ranks";
import {
	ContractModel,
	ContractRunModel,
	DelayedJobModel,
	GameContractMetaModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import { contractOverdueFeeCents } from "@hype/game-contract";

import { DUE_MARGIN_MS } from "../../../jobs/stream/arming";
import {
	armRecords,
	armRuleFor,
	fireTogether,
	queueRows,
} from "../../../jobs/test-helpers";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { contractsOverdueJob } from "./jobs";
import { contractOverdueAt } from "./overdue";

const STEAM = "76561198000000077";
const DAY = 86_400_000;
const LEVEL = 3;
const LIMIT_SECONDS = 86_400;

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests(["Contract", "ContractRun"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await DelayedJobModel.deleteMany({});
});

describe("game-contracts-overdue via the delayed job queue", () => {
	test("armed at deadline + grace; queue + backstop + lock-less run charge once", async () => {
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({
			credits: 100_000,
			name: "Runner",
			steamId: STEAM,
			userId,
		});
		const contract = await ContractModel.create({
			description: "Clean up the streets",
			enabled: true,
			name: "Street Sweeper",
		});
		await GameContractMetaModel.create({
			author: "Saxton Hale",
			contractId: contract._id,
			level: LEVEL,
			scoreGoal: 0,
			timeLimitSeconds: LIMIT_SECONDS,
		});
		const acceptedAt = new Date();
		const run = await ContractRunModel.create({
			acceptedAt,
			contractId: contract._id,
			status: "active",
			steamId: STEAM,
			userId,
		});
		const rule = armRuleFor(
			contractsOverdueJob,
			ContractRunModel.collection.collectionName
		);
		await armRecords(rule, [run._id]);
		expect((await queueRows(contractsOverdueJob.name))[0]?.runAt).toEqual(
			new Date(
				contractOverdueAt(acceptedAt, LIMIT_SECONDS).getTime() + DUE_MARGIN_MS
			)
		);

		// Accepted 4 days ago: one day limit + two days grace have passed.
		await ContractRunModel.updateOne(
			{ _id: run._id },
			{ $set: { acceptedAt: new Date(Date.now() - 4 * DAY) } }
		);
		await armRecords(rule, [run._id]);
		await fireTogether(contractsOverdueJob);

		expect((await ContractRunModel.findById(run._id).lean())?.status).toBe(
			"overdue"
		);
		const fee = contractOverdueFeeCents(LEVEL);
		expect(
			(await ProfileModel.findOne({ steamId: STEAM }).lean())?.credits
		).toBe(100_000 - fee);
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "game:contracts.overdue",
			})
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({ type: "contracts.overdue" })
		).toBe(1);
		expect(await queueRows(contractsOverdueJob.name)).toHaveLength(0);
	});

	test("a class contract is armed for the limit of its rank (#6288)", async () => {
		const contract = await ContractModel.create({
			description: "A long hunt",
			enabled: true,
			name: "The Long Hunt",
		});
		await GameContractMetaModel.create({
			author: "Saxton Hale",
			category: "class",
			contractId: contract._id,
			level: LEVEL,
			tier: "s",
			timeLimitSeconds: 0,
		});
		const acceptedAt = new Date();
		const run = await ContractRunModel.create({
			acceptedAt,
			category: "class",
			contractId: contract._id,
			status: "active",
			steamId: STEAM,
			userId: new mongoose.Types.ObjectId(),
		});
		await armRecords(
			armRuleFor(
				contractsOverdueJob,
				ContractRunModel.collection.collectionName
			),
			[run._id]
		);
		const limitSeconds = RANK_DEFAULTS.s.timeLimitDays * (DAY / 1000);
		expect((await queueRows(contractsOverdueJob.name))[0]?.runAt).toEqual(
			new Date(
				contractOverdueAt(acceptedAt, limitSeconds).getTime() + DUE_MARGIN_MS
			)
		);
	});
});
