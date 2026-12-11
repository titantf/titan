// Shared setup for the commerce test files: the process's shared test
// database (src/testing/db.ts) on the local replica set (transactions need one).
import { afterAll, beforeAll } from "bun:test";

import type { PolarOrder } from "@hype/auth/lib/polar-hooks";
import {
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const { ObjectId } = mongoose.Types;
export type Oid = mongoose.Types.ObjectId;

/** The process's shared test database (`name` is kept for the callers' readability). */
export const testDbUrl = (_name: string) => SERVER_TEST_DB_URL;

/**
 * A clean database with every index built (the unique ones are the
 * exactly-once guards under test); emptied afterwards. When the app's own db
 * module already connected (route tests import the app first), that
 * connection is reused.
 */
export function setupTestDb(name: string): void {
	const url = testDbUrl(name);
	beforeAll(async () => {
		if (mongoose.connection.readyState === 0) {
			await mongoose.connect(url);
		} else {
			await mongoose.connection.asPromise();
		}
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});
}

let steamSeq =
	76_561_198_000_000_000n + BigInt(Math.floor(Math.random() * 1e6));

export async function makeUser(
	balances: { credits?: number; gems?: number } = {},
	extra: Record<string, unknown> = {}
): Promise<Oid> {
	steamSeq += 1n;
	const userId = new ObjectId();
	await ProfileModel.create({
		credits: balances.credits ?? 0,
		gems: balances.gems ?? 0,
		name: `user${steamSeq}`,
		steamId: String(steamSeq),
		tradeUrl: "https://steamcommunity.com/tradeoffer/new/?partner=1&token=x",
		userId,
		...extra,
	});
	return userId;
}

export const profileOf = (userId: Oid) =>
	ProfileModel.findOne({ userId }).lean();

export async function makeItem(
	fields: Record<string, unknown> = {}
): Promise<string> {
	const item = await StoreItemModel.create({
		name: "Test #FF0000Hat",
		price: 500,
		quality: "Rare",
		type: "Consumable",
		...fields,
	});
	return String(item._id);
}

/** Ledger rows of a user for one reason. */
export const ledgerOf = (userId: Oid, reason: string) =>
	LedgerEntryModel.find({ reason, userId }).lean();

/** Run `n` calls at once; returns fulfilled values and rejection reasons. */
export async function race<T>(
	n: number,
	fn: (i: number) => Promise<T>
): Promise<{ ok: T[]; failed: unknown[] }> {
	const results = await Promise.allSettled(
		Array.from({ length: n }, (_, i) => fn(i))
	);
	return {
		failed: results
			.filter((r): r is PromiseRejectedResult => r.status === "rejected")
			.map((r) => r.reason),
		ok: results
			.filter(
				(r): r is PromiseFulfilledResult<Awaited<T>> => r.status === "fulfilled"
			)
			.map((r) => r.value as T),
	};
}

/** A paid Polar order (cents), overridable per test. */
export function polarOrder(
	userId: Oid,
	fields: Record<string, unknown> = {}
): PolarOrder {
	const amount = (fields.net_amount as number | undefined) ?? 500;
	return {
		billing_reason: "purchase",
		checkout_id: null,
		currency: "usd",
		customer: { external_id: String(userId) },
		customer_id: "cus_test",
		description: "Test order",
		discount_amount: 0,
		discount_id: null,
		id: `ord_${new ObjectId().toHexString()}`,
		metadata: {},
		net_amount: amount,
		product: { metadata: {}, name: "Test product" },
		product_id: "prod_test",
		refunded_amount: 0,
		subscription: null,
		subscription_id: null,
		subtotal_amount: amount,
		total_amount: amount,
		...fields,
	} as unknown as PolarOrder;
}
