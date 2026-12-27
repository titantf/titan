// The web app shares these endpoints' responses through Next's data cache
// (`apiGetPublic`, @hype/contracts/public-reads). Pin that each one really is
// viewer-independent and publicly cacheable for at least as long as the web
// reuses it: signed out, 200, `Cache-Control: public, max-age >= revalidate`.
// The web sends no visitor address with them, so none may have a rate limit
// made for one person (titantf/titan#1577).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "./testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose } = await import("@hype/db");
const { PUBLIC_READS } = await import("@hype/contracts/public-reads");
const { createApp } = await import("./app");
const { heldOffBy } = await import("./lib/feature-gate");
const { PUBLIC_READ_LIMIT } = await import("./lib/rate-limit");

const app = createApp();
const MAX_AGE_RE = /max-age=(\d+)/;
const PARAM_RE = /:\w+/g;

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await mongoose.connection.asPromise();
	// Let the models' index builds finish, or they recreate the database.
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.init().catch(() => undefined))
	);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("PUBLIC_READS are public and cacheable", () => {
	for (const { revalidate, sample } of PUBLIC_READS) {
		if (!sample) {
			continue;
		}
		test(`${sample} → public, max-age ≥ ${revalidate}`, async () => {
			const res = await app.request(sample, {
				headers: { "x-forwarded-for": "203.0.113.7" },
			});
			if (heldOffBy(sample)) {
				// Off by default until its security fix lands: nobody gets it.
				expect(res.status).toBe(404);
				return;
			}
			expect(res.status).toBe(200);
			const cacheControl = res.headers.get("cache-control") ?? "";
			expect(cacheControl).toStartWith("public");
			expect(
				Number(MAX_AGE_RE.exec(cacheControl)?.[1] ?? 0)
			).toBeGreaterThanOrEqual(revalidate);
		}, 30_000);
	}
});

describe("PUBLIC_READS have room for the whole website", () => {
	test("no route has a smaller limit per address", async () => {
		const limits = new Map<string, number>();
		for (const { path, sample } of PUBLIC_READS) {
			const url = sample ?? path.replace(PARAM_RE, "sample-1");
			if (heldOffBy(url)) {
				continue;
			}
			// The limiter answers its header whatever the route finds.
			// biome-ignore lint/performance/noAwaitInLoops: one route at a time
			const res = await app.request(url, {
				headers: { "x-forwarded-for": "203.0.113.8" },
			});
			const limit = res.headers.get("x-ratelimit-limit");
			if (limit !== null) {
				limits.set(path, Number(limit));
			}
		}
		// The walk really reads the limits.
		expect(limits.get("/api/core/bans")).toBe(PUBLIC_READ_LIMIT);
		expect(limits.has("/api/items/catalog/:ref")).toBe(true);
		expect(
			[...limits].filter(([, limit]) => limit < PUBLIC_READ_LIMIT)
		).toEqual([]);
	}, 60_000);
});
