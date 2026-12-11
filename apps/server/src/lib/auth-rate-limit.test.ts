// Better Auth's database rate limiter only stops concurrent first requests
// when `rateLimit.key` is unique (its duplicate-insert retry relies on the
// duplicate-key error). Without the index a burst inserted one counter row per
// racer and the effective limit became max × rows.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { AuthRateLimitModel, createDb, mongoose } from "@hype/db";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

const DATABASE_URL = SERVER_TEST_DB_URL;

const MAX = 5;
const BURST = 40;

let db: Awaited<ReturnType<typeof createDb>>;

beforeAll(async () => {
	db = await createDb({ DATABASE_URL, NODE_ENV: "test" });
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("a concurrent burst from one IP gets exactly `max` requests through", async () => {
	const auth = betterAuth({
		advanced: { ipAddress: { ipAddressHeaders: ["x-test-ip"] } },
		baseURL: "http://localhost:3000",
		database: mongodbAdapter(db),
		rateLimit: {
			customRules: { "/ok": { max: MAX, window: 60 } },
			enabled: true,
			storage: "database",
		},
		secret: "test-secret-test-secret-test-secret-0123",
	});
	const responses = await Promise.all(
		Array.from({ length: BURST }, () =>
			auth.handler(
				new Request("http://localhost:3000/api/auth/ok", {
					headers: { "x-test-ip": "203.0.113.7" },
				})
			)
		)
	);
	const statuses = responses.map((response) => response.status);
	expect(statuses.filter((status) => status === 200)).toHaveLength(MAX);
	expect(statuses.filter((status) => status === 429)).toHaveLength(BURST - MAX);
	expect(await AuthRateLimitModel.countDocuments({})).toBe(1);
});

test("beforeSyncIndexes drops keys with duplicate rows", async () => {
	await AuthRateLimitModel.collection.dropIndexes();
	await AuthRateLimitModel.collection.insertMany([
		{ count: 1, key: "dup", lastRequest: Date.now() },
		{ count: 1, key: "dup", lastRequest: Date.now() },
		{ count: 1, key: "solo", lastRequest: Date.now() },
	]);
	await (
		AuthRateLimitModel as unknown as { beforeSyncIndexes: () => Promise<void> }
	).beforeSyncIndexes();
	await AuthRateLimitModel.createIndexes();
	expect(await AuthRateLimitModel.countDocuments({ key: "dup" })).toBe(0);
	expect(await AuthRateLimitModel.countDocuments({ key: "solo" })).toBe(1);
});
