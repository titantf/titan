// withTransaction's commit retry: an UnknownTransactionCommitResult retries
// only the commit (the callback, which may have side effects outside the
// database, runs once) with time-bounded backoff, then surfaces as
// CommitOutcomeUnknownError; any other commit error is rethrown. Commit
// hooks write inside the transaction (commit/abort together).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { createDb, mongoose } from "../index";
import { testDatabaseUrl } from "../testing";
import {
	CommitOutcomeUnknownError,
	runWithCommitHook,
	withTransaction,
} from "./tx";

const DATABASE_URL = testDatabaseUrl(
	"db_tx",
	process.env.DB_TX_TEST_DATABASE_URL
);

const dropTestDb = async () => {
	const { name } = mongoose.connection;
	if (!name.startsWith("hype_test")) {
		throw new Error(`Refusing to drop non-test database ${name}`);
	}
	await mongoose.connection.dropDatabase();
};

const coll = () => mongoose.connection.collection<{ _id: string }>("tx_probe");

beforeAll(async () => {
	await createDb({ DATABASE_URL }, { autoCreate: false, autoIndex: false });
	await dropTestDb();
	await mongoose.connection.createCollection("tx_probe");
}, 60_000);

afterAll(async () => {
	await dropTestDb();
	await mongoose.disconnect();
});

function labelled(message: string, labels: string[]) {
	return Object.assign(new Error(message), { errorLabels: labels });
}

/** A session whose first `failures.length` commits throw the given errors. */
async function flakySession(failures: Error[]) {
	const session = await mongoose.startSession();
	const original = session.commitTransaction.bind(session);
	let commits = 0;
	session.commitTransaction = (async () => {
		commits += 1;
		const failure = failures.shift();
		if (failure) {
			throw failure;
		}
		return await original();
	}) as typeof session.commitTransaction;
	return { commits: () => commits, session };
}

describe("withTransaction commit retry", () => {
	test("UnknownTransactionCommitResult → commit retried, fn runs once, write lands once", async () => {
		const { commits, session } = await flakySession([
			labelled("commit result unknown", ["UnknownTransactionCommitResult"]),
		]);
		let runs = 0;
		try {
			const result = await withTransaction(
				async (s) => {
					runs += 1;
					await coll().insertOne({ _id: "retry" }, { session: s });
					return "ok";
				},
				{ session }
			);
			expect(result).toBe("ok");
		} finally {
			await session.endSession();
		}
		expect(runs).toBe(1);
		expect(commits()).toBe(2);
		expect(await coll().countDocuments({ _id: "retry" })).toBe(1);
	});

	test("an unlabelled commit error is rethrown and the write is rolled back", async () => {
		const { commits, session } = await flakySession([new Error("disk full")]);
		let runs = 0;
		try {
			await expect(
				withTransaction(
					async (s) => {
						runs += 1;
						await coll().insertOne({ _id: "fail" }, { session: s });
					},
					{ session }
				)
			).rejects.toThrow("disk full");
		} finally {
			await session.endSession();
		}
		expect(runs).toBe(1);
		expect(commits()).toBe(1);
		expect(await coll().countDocuments({ _id: "fail" })).toBe(0);
	});
});

const unknown = () =>
	labelled("commit result unknown", ["UnknownTransactionCommitResult"]);

describe("withTransaction commit backoff (chaos-01)", () => {
	test("more unknown results than the old 5 immediate retries still commit, with backoff", async () => {
		const { commits, session } = await flakySession(
			Array.from({ length: 6 }, unknown)
		);
		const started = Date.now();
		try {
			await withTransaction(
				(s) => coll().insertOne({ _id: "backoff" }, { session: s }),
				{ commitBudgetMs: 10_000, session }
			);
		} finally {
			await session.endSession();
		}
		expect(commits()).toBe(7);
		// 50 + 100 + 200 + 400 + 800 + 1600 ms of backoff (minus jitter slack).
		expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
		expect(await coll().countDocuments({ _id: "backoff" })).toBe(1);
	}, 20_000);

	test("an outcome still unknown after the budget → CommitOutcomeUnknownError + hook told", async () => {
		const { session } = await flakySession(Array.from({ length: 50 }, unknown));
		let runs = 0;
		let toldUnknown = 0;
		let committed = 0;
		try {
			await expect(
				runWithCommitHook(
					{
						afterCommit: () => {
							committed += 1;
						},
						beforeCommit: async () => undefined,
						onOutcomeUnknown: () => {
							toldUnknown += 1;
						},
					},
					() =>
						withTransaction(
							async (s) => {
								runs += 1;
								await coll().insertOne({ _id: "unknown" }, { session: s });
							},
							{ commitBudgetMs: 300, session }
						)
				)
			).rejects.toBeInstanceOf(CommitOutcomeUnknownError);
		} finally {
			await session.endSession();
		}
		expect(runs).toBe(1);
		expect(toldUnknown).toBe(1);
		expect(committed).toBe(0);
	});
});

describe("runWithCommitHook", () => {
	test("beforeCommit writes in the same transaction; a nested call runs it once", async () => {
		const calls: string[] = [];
		await runWithCommitHook(
			{
				afterCommit: () => calls.push("after"),
				beforeCommit: async (s) => {
					calls.push("before");
					await coll().insertOne({ _id: "hook-marker" }, { session: s });
				},
			},
			() =>
				withTransaction(async (s) => {
					await coll().insertOne({ _id: "hook-effect" }, { session: s });
					await withTransaction(
						(inner) =>
							coll().insertOne({ _id: "hook-nested" }, { session: inner }),
						{ session: s }
					);
				})
		);
		expect(calls).toEqual(["before", "after"]);
		expect(
			await coll().countDocuments({
				_id: { $in: ["hook-marker", "hook-effect", "hook-nested"] },
			})
		).toBe(3);
	});

	test("a failing beforeCommit aborts the business writes", async () => {
		await expect(
			runWithCommitHook(
				{
					beforeCommit: async (s) => {
						await coll().insertOne({ _id: "fence-marker" }, { session: s });
						throw new Error("lease lost");
					},
				},
				() =>
					withTransaction((s) =>
						coll().insertOne({ _id: "fence-effect" }, { session: s })
					)
			)
		).rejects.toThrow("lease lost");
		expect(
			await coll().countDocuments({
				_id: { $in: ["fence-marker", "fence-effect"] },
			})
		).toBe(0);
	});
});
