// The production bot router (/api/tradebot/bot/*) through createApp() with
// signed requests: its zod bodies are the contract with apps/trade-bot
// (only a Complete exchange pays, key count limits, SteamID64 partners).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
const TOKEN = "bot-token-for-route-tests-0123456789abcdef";
const HMAC = "hmac-secret-for-route-tests-0123456789abcdef";
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.TRADEBOT_ENABLED = "true";
process.env.TRADEBOT_API_TOKEN_SHA256 = createHash("sha256")
	.update(TOKEN)
	.digest("hex");
process.env.TRADEBOT_HMAC_SECRET = HMAC;
process.env.TRADEBOT_BOT_STEAMID = "76561198000000001";
process.env.TRADEBOT_TRADE_URL =
	"https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=abcdEFGH";

const { KeyPaymentModel, mongoose, TradeBotNonceModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../app");
const { canonicalRequest, signCanonical } = await import(
	"../services/tradebot/signing"
);

const app = createApp();

function signed(method: string, path: string, body?: unknown) {
	const raw = body === undefined ? "" : JSON.stringify(body);
	const timestamp = String(Date.now());
	const nonce = randomBytes(16).toString("hex");
	const signature = signCanonical(
		HMAC,
		canonicalRequest({ body: raw, method, nonce, path, timestamp })
	);
	return app.request(path, {
		body: method === "GET" ? undefined : raw,
		headers: {
			authorization: `Bearer ${TOKEN}`,
			"content-type": "application/json",
			"x-bot-nonce": nonce,
			"x-bot-signature": signature,
			"x-bot-timestamp": timestamp,
		},
		method,
	});
}

const fulfilBody = (overrides: Record<string, unknown> = {}) => ({
	keys: ["1234567890"],
	orderId: String(new mongoose.Types.ObjectId()),
	receivedAt: new Date().toISOString(),
	tradeId: "998877",
	tradeOfferId: "7000000001",
	tradeStatus: 3,
	...overrides,
});

beforeAll(async () => {
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await Promise.all([TradeBotNonceModel.init(), KeyPaymentModel.init()]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("/api/tradebot/bot request schemas", () => {
	test("a signed request reaches the handler (unknown order → 404, not 401/400)", async () => {
		const res = await signed("POST", "/api/tradebot/bot/fulfil", fulfilBody());
		expect(res.status).toBe(404);
	});

	test.each([
		["tradeStatus other than 3 (Complete)", { tradeStatus: 2 }],
		["tradeStatus as a string", { tradeStatus: "3" }],
		["no keys", { keys: [] }],
		[
			"more than 1000 keys",
			{ keys: Array.from({ length: 1001 }, (_, i) => `${i + 1}`) },
		],
		["a non-numeric trade id", { tradeId: "abc" }],
		["an invalid order id", { orderId: "nope" }],
	])("fulfil with %s → 400, nothing paid", async (_label, overrides) => {
		const res = await signed(
			"POST",
			"/api/tradebot/bot/fulfil",
			fulfilBody(overrides)
		);
		expect(res.status).toBe(400);
		expect(await KeyPaymentModel.countDocuments({})).toBe(0);
	});

	test("match with a partner that is not a SteamID64 → 400", async () => {
		const res = await signed(
			"GET",
			"/api/tradebot/bot/orders/match?code=HYPE-K7Q2-M9XA&partner=123"
		);
		expect(res.status).toBe(400);
	});

	test("unsigned requests never reach the schemas", async () => {
		const post = await app.request("/api/tradebot/bot/fulfil", {
			body: JSON.stringify(fulfilBody({ tradeStatus: 2 })),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		// Refused before validation (CSRF guard or bot auth), never a 400.
		expect([401, 403]).toContain(post.status);
		const get = await app.request(
			"/api/tradebot/bot/orders/match?code=x&partner=1"
		);
		expect(get.status).toBe(401);
	});
});
