// Feature flags: registry defaults over an empty collection, setFlag audit
// fields and refusal of unknown keys, the in-process cache (TTL, cleared on
// setFlag), the public read and the requireFlag gate.
// Runs against the local replica set (the shared test database, src/testing/db.ts).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { FeatureFlagModel, mongoose } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { requireFlag } = await import("../../lib/flags");
const { flagsRoutes } = await import("../../routes/core/flags");
const {
	clearFlagsCache,
	FLAGS_CACHE_MS,
	getFlags,
	isFlagEnabled,
	isFlagSwitchedOn,
	listFlags,
	setFlag,
} = await import("./flags");

const admin = new mongoose.Types.ObjectId();
/** The registry defaults: what an empty collection answers. */
// hudBuilder: on by default, off for clients until TF2_HUD_BASE_DIR is set.
const DEFAULTS = {
	arcade: true,
	challenges: false,
	exchangeWithdrawals: true,
	fortune: false,
	hudBuilder: false,
	legendsHunt: false,
	wardrobe: true,
};

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await FeatureFlagModel.createCollection();
	await FeatureFlagModel.syncIndexes();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await FeatureFlagModel.deleteMany({});
	clearFlagsCache();
});

describe("flag reads", () => {
	test("an empty collection answers the registry defaults", async () => {
		expect(await getFlags()).toEqual(DEFAULTS);
		expect(await isFlagEnabled("wardrobe")).toBe(true);
		expect(await isFlagEnabled("fortune")).toBe(false);
		const row = (await listFlags()).find((f) => f.key === "wardrobe");
		expect(row).toMatchObject({
			default: true,
			enabled: true,
			key: "wardrobe",
			updatedAt: null,
			updatedBy: null,
		});
		expect(row?.description).toContain("Wardrobe");
	});

	test("a flag that needs the server's setup is off until it is there", async () => {
		// This suite runs without TF2_HUD_BASE_DIR: the switch is on by
		// default, the flag clients see is off.
		expect(await isFlagSwitchedOn("hudBuilder")).toBe(true);
		expect(await isFlagEnabled("hudBuilder")).toBe(false);
		await setFlag("hudBuilder", false, admin);
		expect(await isFlagSwitchedOn("hudBuilder")).toBe(false);
		expect(await isFlagEnabled("hudBuilder")).toBe(false);
	});

	test("rows for keys outside the registry are ignored", async () => {
		await FeatureFlagModel.create({ enabled: true, key: "retired" });
		expect(await getFlags()).toEqual(DEFAULTS);
		expect((await listFlags()).map((f) => f.key)).toEqual([
			"arcade",
			"challenges",
			"fortune",
			"legendsHunt",
			"wardrobe",
			"hudBuilder",
			"exchangeWithdrawals",
		]);
	});
});

describe("setFlag", () => {
	test("stores the value with updatedBy and updatedAt", async () => {
		const before = Date.now();
		const saved = await setFlag("wardrobe", false, String(admin));
		expect(saved).toMatchObject({
			enabled: false,
			key: "wardrobe",
			updatedBy: String(admin),
		});
		expect(Date.parse(saved.updatedAt ?? "")).toBeGreaterThanOrEqual(
			before - 1000
		);
		const doc = await FeatureFlagModel.findOne({ key: "wardrobe" }).lean();
		expect(doc?.enabled).toBe(false);
		expect(String(doc?.updatedBy)).toBe(String(admin));
		expect(await FeatureFlagModel.countDocuments({})).toBe(1);
		// A second switch updates the same row.
		await setFlag("wardrobe", true, admin);
		expect(await FeatureFlagModel.countDocuments({})).toBe(1);
		expect(await isFlagEnabled("wardrobe")).toBe(true);
	});

	test("refuses unknown keys and writes nothing", async () => {
		await expect(setFlag("nope", true, admin)).rejects.toMatchObject({
			code: "FLAG_NOT_FOUND",
			status: 404,
		});
		await expect(setFlag("__proto__", true, admin)).rejects.toMatchObject({
			code: "FLAG_NOT_FOUND",
		});
		await expect(setFlag("wardrobe", true, "not-an-id")).rejects.toMatchObject({
			code: "VALIDATION_ERROR",
		});
		expect(await FeatureFlagModel.countDocuments({})).toBe(0);
	});

	test("reads are cached for the TTL and setFlag clears the cache", async () => {
		expect(await isFlagEnabled("wardrobe")).toBe(true);
		// A write that bypasses setFlag is not seen until the TTL passes...
		await FeatureFlagModel.create({ enabled: false, key: "wardrobe" });
		expect(getFlags()).toBe(getFlags());
		expect(await isFlagEnabled("wardrobe")).toBe(true);
		expect(
			await isFlagEnabled("wardrobe", Date.now() + FLAGS_CACHE_MS + 1)
		).toBe(false);
		// ...while setFlag invalidates at once.
		await setFlag("wardrobe", true, admin);
		expect(await isFlagEnabled("wardrobe")).toBe(true);
		await setFlag("wardrobe", false, admin);
		expect(await isFlagEnabled("wardrobe")).toBe(false);
	});
});

describe("HTTP", () => {
	const app = new Hono<AppEnv>();
	app.route("/api/core/flags", flagsRoutes);
	app.get("/gated", requireFlag("wardrobe"), (c) => c.json({ ok: true }));
	app.onError(onError);

	test("GET /api/core/flags answers every flag, publicly cacheable", async () => {
		const res = await app.request("/api/core/flags");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		expect(await res.json()).toEqual(DEFAULTS);
		await setFlag("wardrobe", false, admin);
		expect(await (await app.request("/api/core/flags")).json()).toEqual({
			...DEFAULTS,
			wardrobe: false,
		});
	});

	test("requireFlag answers 404 NOT_FOUND while the flag is off", async () => {
		expect((await app.request("/gated")).status).toBe(200);
		await setFlag("wardrobe", false, admin);
		const res = await app.request("/gated");
		expect(res.status).toBe(404);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"NOT_FOUND"
		);
		await setFlag("wardrobe", true, admin);
		expect((await app.request("/gated")).status).toBe(200);
	});
});
