// Gems and credits for keys or Refined Metal through the bot: one trade offer
// pays once (also when the bot repeats it or runs twice), the fixed rate of
// the order, and what happens when Steam reverses the trade.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	ExchangeOrderModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StockModel,
	UserModel,
} from "@hype/db";
import { debit, getBalances } from "@hype/db/lib/wallet";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { FOREIGN_TRADE_URL, ownTradeUrl } from "../../testing/trade-url";
import { type ExchangeOrderLean, serializeOrder } from "../commerce/exchange";
import { claimOrder, matchOrder } from "./bot-orders";
import { type TradebotConfig, tradebotConfigFromEnv } from "./config";
import { type FulfilInput, fulfilOrder } from "./fulfil";
import { createOrder, expireStaleOrders } from "./orders";
import { botRates, gemsPerKey } from "./products";
import { adminFulfil, recordTradeVerification } from "./refunds";

const config: TradebotConfig = {
	...tradebotConfigFromEnv({}),
	botSteamId: "76561198000000001",
	enabled: true,
	heartbeatMaxAgeMs: null,
	maxBotFulfilsPerHour: 10_000,
};

let seq = 0;
const nextId = () => {
	seq += 1;
	return String(8_000_000_000 + seq);
};
const assets = (n: number) => Array.from({ length: n }, () => `${nextId()}1`);

async function makeUser() {
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(
		76_561_198_200_000_000n + (BigInt(nextId()) % 1_000_000n)
	);
	await ProfileModel.create({
		name: `trader${steamId}`,
		steamId,
		tradeUrl: ownTradeUrl(steamId),
		userId,
	});
	return { steamId, userId };
}

type Request = Parameters<typeof createOrder>[1];

async function claimed(request: Request) {
	const user = await makeUser();
	const { order } = await createOrder(user.userId, request, config);
	const tradeOfferId = nextId();
	await claimOrder({ orderId: order.id, partner: user.steamId, tradeOfferId });
	const fulfil: FulfilInput = {
		assetIds: assets(order.itemCount),
		item: order.give,
		orderId: order.id,
		receivedAt: new Date(),
		source: "bot",
		tradeId: `9${tradeOfferId}`,
		tradeOfferId,
		tradeStatus: 3,
	};
	return { fulfil, order, tradeOfferId, user };
}

const gemsOf = async (userId: mongoose.Types.ObjectId) =>
	(await getBalances(userId))?.gems ?? 0;

beforeAll(async () => {
	await mongoose.connect(process.env.TRADEBOT_TEST_DB ?? SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ExchangeOrderModel,
			KeyPaymentModel,
			KeyPaymentOrderModel,
			KeyTradeOfferModel,
			ProfileModel,
		].map((m) => m.init())
	);
	await StockModel.create([
		{ priceCents: 169, quantity: 10, type: "key" },
		{ priceCents: 4, quantity: 100, type: "refined" },
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("what an order pays", () => {
	test("a key is worth the refined its shop price buys; no price, no trade", async () => {
		expect(gemsPerKey(169, 4)).toBe(38_025);
		expect(gemsPerKey(0, 4)).toBe(0);
		expect(gemsPerKey(169, 0)).toBe(0);
		const rates = await botRates();
		expect(rates.gemsPerKey).toBe(38_025);
		expect(rates.gemsPerRefined).toBe(900);
		// 26 keys is the most that stays under one exchange order's maximum.
		expect(rates.maxKeys).toBe(26);
	});

	test.each([
		[{ amount: 5, give: "refined", want: "gems" }, 5, 4500],
		[{ amount: 2, give: "keys", want: "gems" }, 2, 76_050],
		[{ amount: 8, give: "refined", want: "credits" }, 8, 216_000],
	] as const)("%p", async (request, itemCount, payout) => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, request, config);
		expect(order).toMatchObject({
			give: request.give,
			itemCount,
			payout,
			product: request.want,
			status: "pending",
		});
		const match = await matchOrder(user.steamId, order.code);
		expect(match).toMatchObject({
			ok: true,
			order: { count: itemCount, give: request.give },
		});
	});

	test.each([
		{ amount: 2, give: "keys", want: "credits" },
		{ amount: 27, give: "keys", want: "gems" },
		{ amount: 7, give: "refined", want: "credits" },
		{ amount: 201, give: "refined", want: "gems" },
		{ amount: 0, give: "refined", want: "gems" },
	] as const)("%p is not offered", async (request) => {
		const user = await makeUser();
		await expect(
			createOrder(user.userId, request, config)
		).rejects.toMatchObject({ status: 400 });
		expect(
			await KeyPaymentOrderModel.countDocuments({ userId: user.userId })
		).toBe(0);
	});

	test("a replayed Idempotency-Key must ask for the same trade", async () => {
		const user = await makeUser();
		const request = { amount: 5, give: "refined", want: "gems" } as const;
		const idempotencyKey = "exchange-replay-1";
		const first = await createOrder(
			user.userId,
			{ ...request, idempotencyKey },
			config
		);
		const again = await createOrder(
			user.userId,
			{ ...request, idempotencyKey },
			config
		);
		expect(again).toEqual({ created: false, order: first.order });
		await expect(
			createOrder(
				user.userId,
				{ ...request, amount: 6, idempotencyKey },
				config
			)
		).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
	});

	test("without the player's own trade URL nothing new is ordered", async () => {
		const { userId } = await makeUser();
		const request = { amount: 5, give: "refined", want: "gems" } as const;
		const idempotencyKey = "exchange-no-link";
		const save = (tradeUrl: string) =>
			ProfileModel.updateOne({ userId }, { $set: { tradeUrl } });
		const order = (input: Request) => createOrder(userId, input, config);

		await save("");
		await expect(order(request)).rejects.toMatchObject({
			code: "TRADE_URL_REQUIRED",
			status: 400,
		});
		await save(FOREIGN_TRADE_URL);
		await expect(order({ months: 1 })).rejects.toMatchObject({
			code: "TRADE_URL_REQUIRED",
		});
		expect(await KeyPaymentOrderModel.countDocuments({ userId })).toBe(0);

		// An order that already exists is still answered after the URL is gone.
		const profile = await ProfileModel.findOne({ userId }).lean();
		await save(ownTradeUrl(profile?.steamId ?? ""));
		const first = await order({ ...request, idempotencyKey });
		await save("");
		expect(await order({ ...request, idempotencyKey })).toEqual({
			created: false,
			order: first.order,
		});
	});
});

describe("one offer pays once", () => {
	test("refined → gems, with the exchange history row and a ledger entry", async () => {
		const { fulfil, order, user } = await claimed({
			amount: 5,
			give: "refined",
			want: "gems",
		});
		const result = await fulfilOrder(fulfil, config);
		expect(result).toMatchObject({
			duplicate: false,
			payment: { keys: 0, payout: 4500, product: "gems", refined: 5 },
		});
		expect(await gemsOf(user.userId)).toBe(4500);
		const rows = await ExchangeOrderModel.find({ userId: user.userId }).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			amount: 4500,
			metalRefined: 5,
			status: "delivered",
			type: "Buy Gems",
		});
		expect(
			await LedgerEntryModel.countDocuments({
				reason: "exchange.bot-gems",
				userId: user.userId,
			})
		).toBe(1);
		const stored = await KeyPaymentOrderModel.findById(order.id).lean();
		expect(stored?.status).toBe("fulfilled");
		expect(stored?.open).toBeUndefined();
	});

	test("the same report again, later and eight times at once → paid once", async () => {
		const { fulfil, user } = await claimed({
			amount: 1,
			give: "keys",
			want: "gems",
		});
		const results = await Promise.all(
			Array.from({ length: 8 }, () => fulfilOrder(fulfil, config))
		);
		expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
		// A restarted bot reports the same offer once more.
		expect((await fulfilOrder(fulfil, config)).duplicate).toBe(true);
		expect(await gemsOf(user.userId)).toBe(38_025);
		const rows = await ExchangeOrderModel.find({ userId: user.userId }).lean<
			ExchangeOrderLean[]
		>();
		expect(rows).toHaveLength(1);
		// The order history names the key, not metal the player never gave.
		expect(rows.map(serializeOrder)).toMatchObject([
			{ given: "1 key", metalRefined: 0 },
		]);
	});

	test("the same items or offer cannot pay a second order", async () => {
		const first = await claimed({
			amount: 3,
			give: "refined",
			want: "credits",
		});
		await fulfilOrder(first.fulfil, config);
		const second = await claimed({
			amount: 3,
			give: "refined",
			want: "credits",
		});
		await expect(
			fulfilOrder({ ...second.fulfil, assetIds: first.fulfil.assetIds }, config)
		).rejects.toMatchObject({ code: "ASSETS_ALREADY_PAID" });
		await expect(
			fulfilOrder(
				{ ...second.fulfil, tradeOfferId: first.tradeOfferId },
				config
			)
		).rejects.toMatchObject({ code: "OFFER_ORDER_MISMATCH" });
		const balances = await getBalances(second.user.userId);
		expect(balances?.credits ?? 0).toBe(0);
	});

	test("the rate is the one the player saw, also after a price change", async () => {
		const { fulfil, user } = await claimed({
			amount: 1,
			give: "keys",
			want: "gems",
		});
		await StockModel.updateOne({ type: "key" }, { priceCents: 400 });
		await fulfilOrder(fulfil, config);
		await StockModel.updateOne({ type: "key" }, { priceCents: 169 });
		expect(await gemsOf(user.userId)).toBe(38_025);
	});

	test("staff can pay an order out by hand, still once", async () => {
		const user = await makeUser();
		const { order } = await createOrder(
			user.userId,
			{ amount: 4, give: "refined", want: "gems" },
			config
		);
		const admin = new mongoose.Types.ObjectId();
		const note = { note: "metal arrived outside the bot" };
		await adminFulfil(order.id, admin, note, config);
		const again = await adminFulfil(order.id, admin, note, config);
		expect(again.duplicate).toBe(true);
		expect(await gemsOf(user.userId)).toBe(3600);
	});
});

describe("wrong trades pay nothing", () => {
	test.each([
		["too few items", { assetIds: ["1"] }, "KEY_COUNT_MISMATCH"],
		[
			"too many items",
			{ assetIds: ["11", "12", "13", "14"] },
			"KEY_COUNT_MISMATCH",
		],
		["keys for a refined order", { item: "keys" }, "ITEM_MISMATCH"],
		["a trade that is not complete", { tradeStatus: 2 }, "TRADE_NOT_COMPLETE"],
	] as const)("%s", async (_label, wrong, code) => {
		const { fulfil, user } = await claimed({
			amount: 3,
			give: "refined",
			want: "gems",
		});
		await expect(
			fulfilOrder({ ...fulfil, ...wrong } as FulfilInput, config)
		).rejects.toMatchObject({ code });
		expect(await gemsOf(user.userId)).toBe(0);
		expect(await KeyPaymentModel.countDocuments({ userId: user.userId })).toBe(
			0
		);
	});

	test("an expired code matches nothing and cannot be claimed or paid", async () => {
		const user = await makeUser();
		const { order } = await createOrder(
			user.userId,
			{ amount: 3, give: "refined", want: "gems" },
			config
		);
		const later = new Date(Date.now() + config.orderTtlMs + 3 * 60_000);
		expect(await matchOrder(user.steamId, order.code, later)).toMatchObject({
			ok: false,
			reason: "ORDER_EXPIRED",
		});
		await expireStaleOrders(later);
		const tradeOfferId = nextId();
		await expect(
			claimOrder(
				{ orderId: order.id, partner: user.steamId, tradeOfferId },
				later
			)
		).rejects.toMatchObject({ code: "ORDER_NOT_CLAIMABLE" });
		await expect(
			fulfilOrder(
				{
					assetIds: assets(3),
					item: "refined",
					orderId: order.id,
					receivedAt: later,
					source: "bot",
					tradeOfferId,
					tradeStatus: 3,
				},
				config
			)
		).rejects.toMatchObject({ code: "ORDER_NOT_FULFILLABLE" });
		expect(await gemsOf(user.userId)).toBe(0);
	});
});

describe("a trade Steam reverses", () => {
	/** What the player and an admin read when `spent` of the payout is gone. */
	async function noticesAfter(request: Request, spent: number) {
		const admin = new mongoose.Types.ObjectId();
		await UserModel.collection.insertOne({ _id: admin, role: "admin" });
		const { fulfil, tradeOfferId, user } = await claimed(request);
		await fulfilOrder(fulfil, config);
		const currency = "want" in request ? request.want : "gems";
		await debit(user.userId, currency, spent, { reason: "exchange.sell" });
		await recordTradeVerification({ tradeOfferId, tradeStatus: 7 });
		const textOf = async (recipientId: typeof admin, type: string) =>
			(await NotificationModel.findOne({ recipientId, type }).lean())?.message;
		const texts = {
			player: await textOf(user.userId, "tradebot.reversed"),
			staff: await textOf(admin, "tradebot.reversal_owed"),
		};
		await UserModel.collection.deleteOne({ _id: admin });
		return texts;
	}

	test("the notices say what was spent: gems, and credits in dollars (#5929)", async () => {
		const gems = await noticesAfter(
			{ amount: 5, give: "refined", want: "gems" },
			4000
		);
		expect(gems.player).toContain(
			"so the gems you got for it were taken back, except 4,000 gems you had already spent."
		);
		expect(gems.staff).toContain("already spent 4,000 gems.");
		const credits = await noticesAfter(
			{ amount: 8, give: "refined", want: "credits" },
			50_050
		);
		expect(credits.player).toContain(
			"taken back, except $500.50 in credits you had already spent."
		);
		expect(credits.staff).toContain("already spent $500.50 in credits.");
	});

	test("nothing left to take: the notice does not say it was taken (#5929)", async () => {
		const { player } = await noticesAfter(
			{ amount: 8, give: "refined", want: "credits" },
			216_000
		);
		expect(player).toContain(
			"You had already spent the $2,160.00 in credits you got for it, so staff will contact you."
		);
		expect(player).not.toContain("taken back");
	});

	test("takes the gems back once, down to zero, and blocks new orders", async () => {
		const { fulfil, tradeOfferId, user } = await claimed({
			amount: 5,
			give: "refined",
			want: "gems",
		});
		await fulfilOrder(fulfil, config);
		await debit(user.userId, "gems", 4000, { reason: "exchange.sell" });
		const report = { tradeOfferId, tradeStatus: 7 };
		expect(await recordTradeVerification(report)).toEqual({ reversed: true });
		await recordTradeVerification(report);
		expect(await gemsOf(user.userId)).toBe(0);
		const payment = await KeyPaymentModel.findOne({ tradeOfferId }).lean();
		expect(payment?.refund?.revokedAmount).toBe(500);
		const row = await ExchangeOrderModel.findOne({
			userId: user.userId,
		}).lean();
		expect(row?.status).toBe("refunded");
		await expect(
			createOrder(
				user.userId,
				{ amount: 5, give: "refined", want: "gems" },
				config
			)
		).rejects.toMatchObject({ code: "KEY_PAYMENTS_BLOCKED" });
	});
});
