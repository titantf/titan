// A daily or weekly run that comes late, or twice, does what the run on time
// would have done (#2304). Against the local replica set (the shared test
// database).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	ContractModel,
	ContractOfferModel,
	ContractTaskModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { job as resetWeekly } from "../../jobs/reset-weekly-rewards";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { weekStamp } from "../game/players-chat/weekly-claim";
import { restockContracts } from "./contracts";

setDefaultTimeout(60_000);

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[ContractModel, ContractOfferModel, ContractTaskModel, ProfileModel].map(
			(m) => m.init()
		)
	);
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("contract restock, late and twice", () => {
	test("a restock cut off half way is finished by the late run, with the same end (#2304)", async () => {
		const contract = await ContractModel.create({
			chance: 100,
			expireSeconds: 86_400,
			maxQuantity: 3,
		});
		await ContractTaskModel.create({ contractId: contract._id });
		// The scheduled time, some hours ago; one of three copies was stocked.
		const now = new Date(Date.now() - 6 * 3_600_000);
		const endsAt = new Date(now.getTime() + 86_400_000);
		const runKey = "cron:test";
		await ContractOfferModel.create({
			contractId: contract._id,
			expiresAt: endsAt,
			restockKey: runKey,
			slot: 0,
			stockedAt: now,
		});
		const restock = () =>
			restockContracts({ now, rollPercent: () => 1, runKey });
		await Promise.all([restock(), restock()]);
		expect((await restock()).stocked).toBe(0);
		const offers = await ContractOfferModel.find({
			contractId: contract._id,
		}).lean();
		expect(offers).toHaveLength(3);
		for (const offer of offers) {
			expect(offer.expiresAt).toEqual(endsAt);
		}
	});
});

describe("reset-weekly-rewards job, late and twice", () => {
	test("two runs in the middle of a week reopen last week's tiers and keep this week's", async () => {
		const startedAt = new Date("2026-10-21T15:00:00.000Z"); // a Wednesday
		const week = weekStamp(startedAt);
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({
			steamId: "76561198000000001",
			userId,
			weekly: { h5: week - 7, h15: week, h30: week - 14 },
		});
		const run = () =>
			resetWeekly.run({
				alert: () => Promise.resolve(),
				log: () => undefined,
				name: "reset-weekly-rewards",
				signal: new AbortController().signal,
				startedAt,
				trigger: "cron",
			});
		await Promise.all([run(), run()]);
		const weekly = async () =>
			(await ProfileModel.findOne({ userId }).lean())?.weekly;
		expect(await weekly()).toMatchObject({ h5: 0, h15: week, h30: 0 });
		// Claimed after the first run: a later one leaves it claimed.
		await ProfileModel.updateOne({ userId }, { $set: { "weekly.h5": week } });
		await run();
		expect(await weekly()).toMatchObject({ h5: week, h15: week, h30: 0 });
	});
});
