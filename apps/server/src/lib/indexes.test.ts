// Startup guard for the exactly-once unique indexes: a missing unique index
// (or one replaced by a plain index on the same key) must be reported, refuse
// to start in production and be repaired by `ensureIndexes` (db:sync-indexes).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { KeyPaymentModel, mongoose } from "@hype/db";
import { ensureIndexes, findMissingUniqueIndexes } from "@hype/db/lib/indexes";
import { testDatabaseUrl } from "../testing/db";
import { assertCriticalIndexes } from "./indexes";

const DB_URL =
	process.env.INDEXES_TEST_DATABASE_URL ?? testDatabaseUrl("critical_indexes");

const MISSING_KEY_PAYMENT = /Missing unique indexes[\s\S]*KeyPayment/u;

const keyPaymentMissing = async () =>
	(await findMissingUniqueIndexes()).filter(
		(issue) =>
			issue.model === "KeyPayment" &&
			JSON.stringify(issue.key) === JSON.stringify({ tradeOfferId: 1 })
	);

const tradeOfferIndexName = async () => {
	const indexes = (await KeyPaymentModel.collection.indexes()) as {
		key: Record<string, unknown>;
		name?: string;
	}[];
	return indexes.find(
		(i) => JSON.stringify(i.key) === JSON.stringify({ tradeOfferId: 1 })
	)?.name;
};

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await mongoose.connection.dropDatabase();
	expect(await ensureIndexes()).toEqual([]);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase().catch(() => undefined);
	await mongoose.disconnect();
}, 60_000);

describe("critical unique indexes", () => {
	test("a fully indexed database passes in production", async () => {
		expect(await findMissingUniqueIndexes()).toEqual([]);
		await assertCriticalIndexes({ production: true });
	});

	test("a dropped unique index is reported: production refuses to start, dev only logs", async () => {
		const name = await tradeOfferIndexName();
		expect(name).toBeDefined();
		await KeyPaymentModel.collection.dropIndex(name as string);
		expect(await keyPaymentMissing()).toHaveLength(1);
		await expect(assertCriticalIndexes({ production: true })).rejects.toThrow(
			MISSING_KEY_PAYMENT
		);
		// Dev: Model.init() is memoised, so the index stays missing — logged, not thrown.
		await assertCriticalIndexes({ production: false });
		expect(await ensureIndexes()).toEqual([]);
		expect(await keyPaymentMissing()).toEqual([]);
	});

	test("a NON-unique index on the same key does not satisfy the guard; sync rebuilds it as unique", async () => {
		const name = await tradeOfferIndexName();
		await KeyPaymentModel.collection.dropIndex(name as string);
		await KeyPaymentModel.collection.createIndex(
			{ tradeOfferId: 1 },
			{ name: name as string }
		);
		expect(await keyPaymentMissing()).toHaveLength(1);
		await expect(assertCriticalIndexes({ production: true })).rejects.toThrow(
			MISSING_KEY_PAYMENT
		);
		expect(await ensureIndexes()).toEqual([]);
		expect(await keyPaymentMissing()).toEqual([]);
		const rebuilt = (
			(await KeyPaymentModel.collection.indexes()) as {
				name?: string;
				unique?: boolean;
			}[]
		).find((i) => i.name === name);
		expect(rebuilt?.unique).toBe(true);
	});

	test("a unique index with a different partial filter does not satisfy the guard", async () => {
		const name = await tradeOfferIndexName();
		await KeyPaymentModel.collection.dropIndex(name as string);
		await KeyPaymentModel.collection.createIndex(
			{ tradeOfferId: 1 },
			{
				name: name as string,
				partialFilterExpression: { tradeOfferId: { $eq: "never" } },
				unique: true,
			}
		);
		expect(await keyPaymentMissing()).toHaveLength(1);
		expect(await ensureIndexes()).toEqual([]);
		expect(await keyPaymentMissing()).toEqual([]);
	});
});
