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

const { KeyPaymentModel, mongoose, TradeBotNonceModel, TradeBotStockModel } =
	await import("@hype/db");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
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
	assetIds: ["1234567890"],
	item: "keys",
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
		["no items", { assetIds: [] }],
		["an item the bot does not take", { item: "hats" }],
		[
			"more than 1000 items",
			{ assetIds: Array.from({ length: 1001 }, (_, i) => `${i + 1}`) },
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
			"/api/tradebot/bot/orders/match?code=TITAN-K7Q2-M9XA&partner=123"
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

describe("POST /api/tradebot/bot/donations/decide", () => {
	test("a gift offer of 1000 items is not too large to answer", async () => {
		const res = await signed("POST", "/api/tradebot/bot/donations/decide", {
			filler: "x".repeat(200_000),
			items: [],
			message: "",
			partner: "76561198000000002",
			tradeOfferId: "7000000009",
		});
		// Read and refused for its empty list, not for its size (413).
		expect(res.status).toBe(400);
	});
});

describe("POST /api/tradebot/bot/stock", () => {
	const path = "/api/tradebot/bot/stock";
	const item = { assetId: "123", name: "Mann Co. Supply Crate Key" };

	test("keeps the bot's last report", async () => {
		const first = await signed("POST", path, {
			items: [item, { assetId: "124", name: "Refined Metal" }],
		});
		expect(first.status).toBe(200);
		expect((await signed("POST", path, { items: [item] })).status).toBe(200);
		const reports = await TradeBotStockModel.find({}).lean();
		expect(
			reports.map((report) =>
				report.items.map(({ assetId, name }) => ({ assetId, name }))
			)
		).toEqual([[item]]);
	});

	test("refuses a report it cannot read, and one without the signature", async () => {
		const bad = await signed("POST", path, {
			items: [{ assetId: "abc", name: "Refined Metal" }],
		});
		expect(bad.status).toBe(400);
		const unsigned = await app.request(path, {
			body: JSON.stringify({ items: [] }),
			headers: { "content-type": "application/json" },
			method: "POST",
		});
		expect([401, 403]).toContain(unsigned.status);
	});
});

describe("/api/tradebot/bot/payouts (switched off)", () => {
	test("hands nothing out and lists nothing", async () => {
		const claim = await signed("POST", "/api/tradebot/bot/payouts/claim", {});
		expect(claim.status).toBe(200);
		expect(await claim.json()).toEqual({
			payout: null,
			reservedAssetIds: [],
		});
		const open = await signed("GET", "/api/tradebot/bot/payouts/open");
		expect(await open.json()).toEqual({ payouts: [], reservedAssetIds: [] });
		const items = await signed("GET", "/api/tradebot/bot/payouts/open?items=1");
		expect(await items.json()).toEqual({ payouts: [], reservedAssetIds: [] });
	});

	test("only a complete trade counts as delivered (400)", async () => {
		const body = {
			orderId: String(new mongoose.Types.ObjectId()),
			result: "delivered",
			tradeId: "1",
			tradeOfferId: "2",
		};
		const path = "/api/tradebot/bot/payouts/settle";
		const wrong = await signed("POST", path, { ...body, tradeStatus: 2 });
		expect(wrong.status).toBe(400);
		const unknown = await signed("POST", path, { ...body, tradeStatus: 3 });
		expect(unknown.status).toBe(404);
	});

	test("delivered ones are still looked at again", async () => {
		const base = "/api/tradebot/bot/payouts";
		const due = await signed("GET", `${base}/delivered`);
		expect(due.status).toBe(200);
		expect(await due.json()).toEqual({ payouts: [] });
		const body = {
			orderId: String(new mongoose.Types.ObjectId()),
			tradeOfferId: "2",
		};
		const noStatus = await signed("POST", `${base}/verify`, body);
		expect(noStatus.status).toBe(400);
		const unknown = await signed("POST", `${base}/verify`, {
			...body,
			tradeStatus: 3,
		});
		expect(unknown.status).toBe(404);
		expect((await app.request(`${base}/delivered`)).status).toBe(401);
	});

	test("needs the bot's signature", async () => {
		const res = await app.request("/api/tradebot/bot/payouts/open");
		expect(res.status).toBe(401);
	});
});

describe("/api/tradebot/bot/order-offers (switched off)", () => {
	const base = "/api/tradebot/bot/order-offers";
	const order = `${base}/${new mongoose.Types.ObjectId()}`;

	test("hands nothing out, lists nothing and knows no offer", async () => {
		const claim = await signed("POST", `${base}/claim`, {});
		expect(claim.status).toBe(200);
		expect(await claim.json()).toEqual({ offer: null });
		const open = await signed("GET", `${base}/open`);
		expect(await open.json()).toEqual({ offers: [] });
		const known = await signed("GET", `${base}/known/123`);
		expect(await known.json()).toEqual({ orderId: null });
		const ready = await signed("POST", `${order}/ready`, {});
		expect(await ready.json()).toEqual({ ready: false });
	});

	test("refuses what it cannot read (400) and unknown orders (404)", async () => {
		const status = async (path: string, body: unknown) =>
			(await signed("POST", path, body)).status;
		expect(await status(`${order}/sent`, { tradeOfferId: "x" })).toBe(400);
		expect(await status(`${base}/nope/sent`, { tradeOfferId: "1" })).toBe(400);
		expect(await status(`${order}/release`, { reason: "no!" })).toBe(400);
		expect(await status(`${order}/sent`, { tradeOfferId: "1" })).toBe(404);
		expect(await status(`${order}/accepted`, { tradeOfferId: "1" })).toBe(404);
	});

	test("needs the bot's signature; the player's part a sign-in", async () => {
		const answers = await Promise.all(
			[`${base}/open`, `${base}/known/123`, "/api/tradebot/backpack"].map(
				(path) => app.request(path)
			)
		);
		expect(answers.map((res) => res.status)).toEqual([401, 401, 401]);
		const switched = await Promise.all(
			["offer", "self"].map((way) =>
				app.request(
					`/api/tradebot/orders/${new mongoose.Types.ObjectId()}/${way}`,
					{
						headers: {
							"idempotency-key": crypto.randomUUID(),
							origin: new URL(ENV.BETTER_AUTH_URL).origin,
						},
						method: "POST",
					}
				)
			)
		);
		expect(switched.map((res) => res.status)).toEqual([401, 401]);
	});
});
