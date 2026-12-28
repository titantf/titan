// Wallet + transaction primitives against a real replica set (own database).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { createDb, mongoose } from "../index";
import { LedgerEntryModel, ProfileModel } from "../models/core";
import { testDatabaseUrl } from "../testing";
import { withTransaction } from "./tx";
import {
	applyDeltas,
	credit,
	debit,
	getBalances,
	InsufficientFunds,
	transfer,
	WalletError,
} from "./wallet";

const DATABASE_URL = testDatabaseUrl(
	"db_wallet",
	process.env.DB_TEST_DATABASE_URL
);

const dropTestDb = async () => {
	const { name } = mongoose.connection;
	if (!name.startsWith("hype_test")) {
		throw new Error(`Refusing to drop non-test database ${name}`);
	}
	await mongoose.connection.dropDatabase();
};

let seq = 0;
async function makeProfile(balances: Record<string, number> = {}) {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	await ProfileModel.create({
		steamId: String(76_561_197_960_265_728n + BigInt(seq)),
		userId,
		...balances,
	});
	return userId;
}

beforeAll(async () => {
	// Only the models under test get indexes (built and awaited below).
	await createDb({ DATABASE_URL }, { autoCreate: false, autoIndex: false });
	await dropTestDb();
	await Promise.all([
		ProfileModel.createIndexes(),
		LedgerEntryModel.createIndexes(),
	]);
}, 120_000);

afterAll(async () => {
	await dropTestDb();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await LedgerEntryModel.deleteMany({});
});

describe("debit / credit", () => {
	test("move balances and append ledger rows with refs", async () => {
		const userId = await makeProfile({ credits: 1000 });
		const refId = new mongoose.Types.ObjectId();
		expect(
			await debit(userId, "credits", 300, {
				reason: "test.buy",
				ref: { id: refId, type: "Order" },
			})
		).toBe(700);
		expect(await credit(userId, "gems", 5, { reason: "test.reward" })).toBe(5);
		expect(await getBalances(userId)).toMatchObject({ credits: 700, gems: 5 });

		const rows = await LedgerEntryModel.find({ userId })
			.sort({ _id: 1 })
			.lean();
		expect(rows.map((r) => [r.currency, r.delta, r.balanceAfter])).toEqual([
			["credits", -300, 700],
			["gems", 5, 5],
		]);
		expect(rows[0]?.refType).toBe("Order");
		expect(rows[0]?.refId).toBe(String(refId));
	});

	test("never overdraws and leaves no ledger row on failure", async () => {
		const userId = await makeProfile({ credits: 100 });
		const error = await debit(userId, "credits", 101, { reason: "x" }).catch(
			(e: unknown) => e
		);
		expect(error).toBeInstanceOf(InsufficientFunds);
		expect(error).toMatchObject({ currency: "credits", required: 101 });
		expect((await getBalances(userId))?.credits).toBe(100);
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
	});

	test("concurrent debits spend each cent at most once", async () => {
		const userId = await makeProfile({ credits: 500 });
		// One slow commit holds the profile for seconds on a busy machine. The
		// others then run out of the usual 5 retries, which a client answers by
		// asking again (503 TRANSACTION_CONFLICT). Here they keep asking.
		const results = await Promise.allSettled(
			Array.from({ length: 10 }, () =>
				withTransaction(
					(session) =>
						debit(userId, "credits", 100, { reason: "race", session }),
					{ maxRetries: 40 }
				)
			)
		);
		const refused = results.flatMap((r) =>
			r.status === "rejected" ? [r.reason] : []
		);
		for (const error of refused) {
			expect(error).toBeInstanceOf(InsufficientFunds);
		}
		expect(refused).toHaveLength(5);
		expect((await getBalances(userId))?.credits).toBe(0);
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(5);
	}, 30_000);

	test("validates amounts, currencies and the profile", async () => {
		const userId = await makeProfile();
		const invalid = await Promise.allSettled(
			[0, -1, 1.5, Number.NaN].map((amount) =>
				credit(userId, "credits", amount, { reason: "x" })
			)
		);
		for (const r of invalid) {
			expect(r.status === "rejected" && r.reason).toBeInstanceOf(WalletError);
		}
		await expect(
			applyDeltas(userId, { bogus: 1 } as never, { reason: "x" })
		).rejects.toMatchObject({ code: "INVALID_CURRENCY" });
		await expect(
			credit(new mongoose.Types.ObjectId(), "credits", 1, { reason: "x" })
		).rejects.toMatchObject({ code: "PROFILE_NOT_FOUND" });
	});
});

describe("applyDeltas", () => {
	test("applies several currencies atomically", async () => {
		const userId = await makeProfile({ credits: 50, gems: 10 });
		const balances = await applyDeltas(
			userId,
			{ credits: 25, gems: -10 },
			{ reason: "exchange" }
		);
		expect(balances).toMatchObject({ credits: 75, gems: 0 });
		// One short currency rejects the whole change.
		await expect(
			applyDeltas(userId, { credits: -10, gems: -1 }, { reason: "x" })
		).rejects.toMatchObject({ currency: "gems", required: 1 });
		expect(await getBalances(userId)).toMatchObject({ credits: 75, gems: 0 });
	});
});

describe("transfer + withTransaction", () => {
	test("transfer moves funds and rejects self-transfers", async () => {
		const a = await makeProfile({ credits: 200 });
		const b = await makeProfile();
		expect(await transfer(a, b, "credits", 150, { reason: "gift" })).toEqual({
			from: 50,
			to: 150,
		});
		await expect(
			transfer(a, a, "credits", 1, { reason: "gift" })
		).rejects.toBeInstanceOf(WalletError);
		await expect(
			transfer(a, b, "credits", 51, { reason: "gift" })
		).rejects.toBeInstanceOf(InsufficientFunds);
		expect((await getBalances(a))?.credits).toBe(50);
		expect((await getBalances(b))?.credits).toBe(150);
	});

	test("nested wallet ops roll back with the outer transaction", async () => {
		const userId = await makeProfile({ credits: 100 });
		await expect(
			withTransaction(async (session) => {
				await debit(userId, "credits", 60, { reason: "a", session });
				await credit(userId, "gems", 3, { reason: "b", session });
				throw new Error("boom");
			})
		).rejects.toThrow("boom");
		expect(await getBalances(userId)).toMatchObject({ credits: 100, gems: 0 });
		expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
	});

	test("retries the callback on TransientTransactionError", async () => {
		let calls = 0;
		const result = await withTransaction(() => {
			calls += 1;
			if (calls < 3) {
				const error = new Error("transient") as Error & {
					errorLabels: string[];
				};
				error.errorLabels = ["TransientTransactionError"];
				return Promise.reject(error);
			}
			return Promise.resolve("done");
		});
		expect(result).toBe("done");
		expect(calls).toBe(3);
	});
});
