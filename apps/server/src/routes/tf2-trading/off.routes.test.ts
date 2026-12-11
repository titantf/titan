// The Outpost with TF2_TRADING_API_ENABLED left unset (the default): the
// status read says it is off and every board route answers 404 FEATURE_OFF,
// signed in or not, before any other check. The flag must be exactly "true"
// to open the board, so a malformed value keeps it shut too.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	TF2_TRADING_API_PATH,
	TF2_TRADING_STATUS_PATH,
} from "@hype/contracts/tf2-trading/status";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setTestEnv } from "../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });
delete process.env.TF2_TRADING_API_ENABLED;

const { mongoose } = await import("@hype/db");
const { createApp } = await import("../../app");
const { ENV } = await import("../../env.server");
const { featureOn } = await import("../../lib/feature-gate");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const ID = "0123456789abcdef01234567";

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("the Outpost held off", () => {
	test("the flag reads off", () => {
		expect(featureOn("TF2_TRADING_API_ENABLED")).toBe(false);
	});

	test("GET /trading-status answers enabled false", async () => {
		const res = await app.request(TF2_TRADING_STATUS_PATH);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ enabled: false });
	});

	test.each([
		["GET", "/items"],
		["GET", "/listings"],
		["POST", "/listings"],
		["GET", `/classifieds/${ID}`],
		["PATCH", `/comments/${ID}`],
		["GET", "/bookmarks"],
		["GET", "/traders/76561198000000001"],
		["GET", "/moderation/reports"],
		["PUT", `/moderation/posts/${ID}/visibility`],
	])("%s %s answers 404 FEATURE_OFF", async (method, path) => {
		const res = await app.request(`${TF2_TRADING_API_PATH}${path}`, {
			body: method === "GET" ? undefined : "{}",
			headers: { "content-type": "application/json", origin: ORIGIN },
			method,
		});
		expect(res.status).toBe(404);
		expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
			"FEATURE_OFF"
		);
	});
});
