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
const { requireFlagOrTester, requireFlag } = await import("../../lib/flags");
const { flagsRoutes } = await import("../../routes/core/flags");
const {
	clearFlagsCache,
	FLAGS_CACHE_MS,
	getFlags,
	isFlagEnabled,
	listFlags,
	setFlag,
} = await import("./flags");

const admin = new mongoose.Types.ObjectId();
/** The registry defaults: what an empty collection answers. */
const DEFAULTS = {
	auctions: false,
	bingo: false,
	blackjack: false,
	botOrders: true,
	botWithdrawals: true,
	challengeNow: true,
	crash: false,
	crossServerChat: true,
	fishing: false,
	houseAuctions: false,
	liveTrades: false,
	mentionSoundDiscord: true,
	mentionSoundIcq: true,
	mentionSoundMsn: true,
	mentionSoundSkype: true,
	mentionSoundSlack: true,
	mentionSoundSteam: true,
	mentionSoundTeams: true,
	mentionSoundTelegram: true,
	mentionSoundWhatsapp: true,
	mine: false,
	mines: false,
	plinko: false,
	poker: false,
	rhythm: false,
	roulette: false,
	slide: false,
	wearLoadouts: true,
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
		expect(await isFlagEnabled("botWithdrawals")).toBe(true);
		const row = (await listFlags()).find((f) => f.key === "botWithdrawals");
		expect(row).toMatchObject({
			default: true,
			enabled: true,
			key: "botWithdrawals",
			updatedAt: null,
			updatedBy: null,
		});
		expect(row?.description).toContain("trade bot");
	});

	test("rows for keys outside the registry are ignored", async () => {
		await FeatureFlagModel.create({ enabled: true, key: "retired" });
		expect(await getFlags()).toEqual(DEFAULTS);
		expect((await listFlags()).map((f) => f.key)).toEqual([
			"challengeNow",
			"crossServerChat",
			"botOrders",
			"botWithdrawals",
			"wearLoadouts",
			"mine",
			"fishing",
			"auctions",
			"houseAuctions",
			"liveTrades",
			"bingo",
			"roulette",
			"blackjack",
			"poker",
			"crash",
			"rhythm",
			"mines",
			"plinko",
			"slide",
			"mentionSoundSkype",
			"mentionSoundTeams",
			"mentionSoundDiscord",
			"mentionSoundWhatsapp",
			"mentionSoundTelegram",
			"mentionSoundSlack",
			"mentionSoundMsn",
			"mentionSoundIcq",
			"mentionSoundSteam",
		]);
	});
});

describe("setFlag", () => {
	test("stores the value with updatedBy and updatedAt", async () => {
		const before = Date.now();
		const saved = await setFlag("botWithdrawals", false, String(admin));
		expect(saved).toMatchObject({
			enabled: false,
			key: "botWithdrawals",
			updatedBy: String(admin),
		});
		expect(Date.parse(saved.updatedAt ?? "")).toBeGreaterThanOrEqual(
			before - 1000
		);
		const doc = await FeatureFlagModel.findOne({
			key: "botWithdrawals",
		}).lean();
		expect(doc?.enabled).toBe(false);
		expect(String(doc?.updatedBy)).toBe(String(admin));
		expect(await FeatureFlagModel.countDocuments({})).toBe(1);
		// A second switch updates the same row.
		await setFlag("botWithdrawals", true, admin);
		expect(await FeatureFlagModel.countDocuments({})).toBe(1);
		expect(await isFlagEnabled("botWithdrawals")).toBe(true);
	});

	test("refuses unknown keys and writes nothing", async () => {
		await expect(setFlag("nope", true, admin)).rejects.toMatchObject({
			code: "FLAG_NOT_FOUND",
			status: 404,
		});
		await expect(setFlag("__proto__", true, admin)).rejects.toMatchObject({
			code: "FLAG_NOT_FOUND",
		});
		await expect(
			setFlag("botWithdrawals", true, "not-an-id")
		).rejects.toMatchObject({
			code: "VALIDATION_ERROR",
		});
		expect(await FeatureFlagModel.countDocuments({})).toBe(0);
	});

	test("reads are cached for the TTL and setFlag clears the cache", async () => {
		expect(await isFlagEnabled("botWithdrawals")).toBe(true);
		// A write that bypasses setFlag is not seen until the TTL passes...
		await FeatureFlagModel.create({ enabled: false, key: "botWithdrawals" });
		expect(getFlags()).toBe(getFlags());
		expect(await isFlagEnabled("botWithdrawals")).toBe(true);
		expect(
			await isFlagEnabled("botWithdrawals", Date.now() + FLAGS_CACHE_MS + 1)
		).toBe(false);
		// ...while setFlag invalidates at once.
		await setFlag("botWithdrawals", true, admin);
		expect(await isFlagEnabled("botWithdrawals")).toBe(true);
		await setFlag("botWithdrawals", false, admin);
		expect(await isFlagEnabled("botWithdrawals")).toBe(false);
	});
});

describe("HTTP", () => {
	const app = new Hono<AppEnv>();
	app.route("/api/core/flags", flagsRoutes);
	app.get("/gated", requireFlag("botWithdrawals"), (c) => c.json({ ok: true }));
	app.get("/either", requireFlagOrTester("auctions", "houseAuctions"), (c) =>
		c.json({ ok: true })
	);
	app.onError(onError);

	test("GET /api/core/flags answers every flag, publicly cacheable", async () => {
		const res = await app.request("/api/core/flags");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		expect(await res.json()).toEqual(DEFAULTS);
		await setFlag("botWithdrawals", false, admin);
		expect(await (await app.request("/api/core/flags")).json()).toEqual({
			...DEFAULTS,
			botWithdrawals: false,
		});
	});

	test("requireFlag answers 404 NOT_FOUND while the flag is off", async () => {
		await setFlag("botWithdrawals", false, admin);
		const res = await app.request("/gated");
		expect(res.status).toBe(404);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"NOT_FOUND"
		);
		await setFlag("botWithdrawals", true, admin);
		expect((await app.request("/gated")).status).toBe(200);
		await setFlag("botWithdrawals", false, admin);
		expect((await app.request("/gated")).status).toBe(404);
	});

	test("requireFlagOrTester answers 404 only while all of its flags are off", async () => {
		const status = async () => (await app.request("/either")).status;
		expect(await status()).toBe(404);
		await setFlag("houseAuctions", true, admin);
		expect(await status()).toBe(200);
		await setFlag("auctions", true, admin);
		await setFlag("houseAuctions", false, admin);
		expect(await status()).toBe(200);
		await setFlag("auctions", false, admin);
		expect(await status()).toBe(404);
	});
});
