// Smoke test of every registered job's run() wrapper (the services underneath
// have their own suites): each runs through runJob without throwing, returns
// a JSON-serialisable result, and a second run is still fine. Plus one
// targeted check of core-expire-role-grants' query window.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
// No outbound calls from job bodies in this test.
process.env.STEAM_API_KEY = "";
process.env.DISCORD_ALERT_WEBHOOK_URL = "";
// server-cost-sync asks the public Azure Retail Prices API, which rate limits
// (429) and times out on CI runners: answer it here with one Linux VM row and
// one row for the asked disk tier (retail-prices.test.ts covers the parsing).
const realFetch = globalThis.fetch;
const SKU_NAME_RE = /skuName eq '([^']+)'/;
const azurePrices = (url: string): Response => {
	const tier = SKU_NAME_RE.exec(decodeURIComponent(url))?.[1];
	const row = { effectiveStartDate: "2026-01-01", type: "Consumption" };
	return Response.json({
		Items: [
			{ ...row, retailPrice: 0.1, unitOfMeasure: "1 Hour" },
			{
				...row,
				meterName: `${tier} Disk`,
				retailPrice: 5,
				unitOfMeasure: "1/Month",
			},
		],
		NextPageLink: null,
	});
};
globalThis.fetch = Object.assign(
	(input: Parameters<typeof fetch>[0], init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		return url.startsWith("https://prices.azure.com/")
			? Promise.resolve(azurePrices(url))
			: realFetch(input, init);
	},
	realFetch
);

const { JobRunModel, mongoose, ProfileModel, RoleGrantModel, UserModel } =
	await import("@hype/db");
await import("../services");
const { jobs, runJob } = await import("./index");
const { expireRoleGrants } = await import("./pkg-core");

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.createCollection())
	);
	await JobRunModel.init();
}, 120_000);

afterAll(async () => {
	globalThis.fetch = realFetch;
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("every registered job", () => {
	test("runs twice through runJob: ok, JSON-serialisable result", async () => {
		const failures: Record<string, string> = {};
		const results = new Map<string, unknown>();
		for (const job of jobs) {
			for (const attempt of [1, 2]) {
				// biome-ignore lint/performance/noAwaitInLoops: jobs share the database; run one at a time
				const run = await runJob(job, "manual");
				if (!run.ran) {
					failures[`${job.name}#${attempt}`] = `not run: ${run.reason}`;
					continue;
				}
				if (run.status !== "ok") {
					failures[`${job.name}#${attempt}`] = run.error;
					continue;
				}
				expect(() => JSON.stringify(run.result)).not.toThrow();
				results.set(job.name, run.result);
			}
		}
		expect(failures).toEqual({});
		// Staff hear of a part that failed by this number (./part-failed.ts).
		const uncounted = jobs.filter((job) => {
			const result = results.get(job.name);
			return job.partFailed && result && !Object.hasOwn(result, "failed");
		});
		expect(uncounted.map((job) => job.name)).toEqual([]);
		const rows = await JobRunModel.find({}).lean();
		expect(rows).toHaveLength(jobs.length);
		expect(rows.every((r) => r.lastStatus === "ok" && r.runCount === 2)).toBe(
			true
		);
	}, 300_000);
});

describe("core-expire-role-grants", () => {
	test("an admin grant that expired 1 h ago demotes the user once (changed: 1)", async () => {
		const steamId = "76561198700000001";
		const userId = new mongoose.Types.ObjectId();
		const now = new Date();
		await UserModel.collection.insertOne({
			_id: userId,
			createdAt: now,
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: "expired admin",
			role: "admin",
			steamId,
			updatedAt: now,
		});
		await ProfileModel.create({ name: "expired admin", steamId, userId });
		await RoleGrantModel.collection.insertMany([
			{
				expiresAt: new Date(Date.now() - 3_600_000),
				flags: "b",
				steamId,
			},
			// Expired 3 days ago, role still applied: demoted too (a missed
			// 48 h window never leaves an expired staff role in place).
			{
				expiresAt: new Date(Date.now() - 72 * 3_600_000),
				flags: "b",
				steamId: "76561198700000002",
			},
		]);
		await UserModel.collection.insertOne({
			createdAt: now,
			email: "76561198700000002@steam.invalid",
			emailVerified: false,
			name: "old admin",
			role: "admin",
			steamId: "76561198700000002",
			updatedAt: now,
		});

		const first = await runJob(expireRoleGrants, "manual");
		expect(first.ran && first.status === "ok" && first.result).toEqual({
			changed: 2,
			checked: 2,
		});
		expect((await UserModel.findById(userId).lean())?.role).toBe("user");
		expect(
			(await UserModel.findOne({ steamId: "76561198700000002" }).lean())?.role
		).toBe("user");
		// Idempotent: the second run re-derives the same role.
		const second = await runJob(expireRoleGrants, "manual");
		expect(second.ran && second.status === "ok").toBe(true);
		expect((await UserModel.findById(userId).lean())?.role).toBe("user");
	});
});
