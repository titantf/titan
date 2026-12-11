// Trade bot backend tests: order lifecycle, idempotent fulfilment (one grant
// per trade offer, also under concurrency), bot auth (token, HMAC, replay).
// Runs against the local replica set in a throwaway database.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";

import {
	DonationModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	mongoose,
	NotificationModel,
	PaymentOrderModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	ProfileModel,
	TradeBotHeartbeatModel,
	TradeBotNonceModel,
} from "@hype/db";
import { Hono } from "hono";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { adminListOrders } from "./admin-lists";
import type { NonceStore } from "./auth";
import { botAuth, mongoNonceStore } from "./auth";
import { extractOrderCodes, generateOrderCode, isOrderCode } from "./code";
import type { TradebotConfig } from "./config";
import {
	botApiSecrets,
	priceInKeys,
	publicConfig,
	tradebotConfigFromEnv,
} from "./config";
import type { FulfilInput } from "./orders";
import {
	adminFailOrder,
	adminFlagRefund,
	adminFulfil,
	cancelOrder,
	claimOrder,
	countStuckOrders,
	createOrder,
	DECLINE_MESSAGES,
	expireStaleOrders,
	fulfilOrder,
	getCurrentOrder,
	getOfferRecord,
	listPaymentsToVerify,
	listUnfulfilled,
	matchOrder,
	recordDecline,
	recordHeartbeat,
	recordTradeVerification,
	releaseLease,
	releaseOrder,
} from "./orders";
import {
	canonicalRequest,
	sha256Hex,
	signCanonical,
	tokenMatches,
} from "./signing";

const DB_URL = process.env.TRADEBOT_TEST_DB ?? SERVER_TEST_DB_URL;

const { ObjectId } = mongoose.Types;

const TOKEN = "bot-token-for-tests-0123456789abcdef";
const HMAC = "hmac-secret-for-tests-0123456789abcdef-xyz";

const config: TradebotConfig = {
	botSteamId: "76561198000000001",
	configured: true,
	enabled: true,
	heartbeatMaxAgeMs: null,
	hmacSecrets: [HMAC],
	keysPerMonth: 2,
	keysPerYear: 20,
	keyValueCents: 180,
	maxBotFulfilsPerHour: 10_000,
	maxMonths: 12,
	orderTtlMs: 30 * 60_000,
	tokenSha256s: [sha256Hex(TOKEN)],
	tradeUrl:
		"https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=abcdEFGH",
};

let steamSeq = 76_561_198_100_000_000n;
let offerSeq = 7_000_000_000;
const nextOfferId = () => {
	offerSeq += 1;
	return String(offerSeq);
};
const assets = (n: number) =>
	Array.from({ length: n }, () => `${nextOfferId()}0`);

/** What the bot sends for a Complete Steam exchange. */
const botFulfil = (
	orderId: string,
	tradeOfferId: string,
	keys: string[],
	extra: Partial<FulfilInput> = {}
): FulfilInput => ({
	assetIds: keys,
	orderId,
	receivedAt: new Date(),
	source: "bot",
	tradeId: `9${tradeOfferId}`,
	tradeOfferId,
	tradeStatus: 3,
	...extra,
});

async function makeUser(fields: Record<string, unknown> = {}) {
	steamSeq += 1n;
	const userId = new ObjectId();
	await ProfileModel.create({
		name: `payer${steamSeq}`,
		steamId: String(steamSeq),
		userId,
		...fields,
	});
	return { steamId: String(steamSeq), userId };
}

const profileOf = (userId: mongoose.Types.ObjectId) =>
	ProfileModel.findOne({ userId }).lean<{ plusUntil?: Date }>();

/** Create + claim an order the way the bot does; returns ids. */
async function acceptedOrder(months = 1) {
	const user = await makeUser();
	const { order } = await createOrder(user.userId, { months }, config);
	const tradeOfferId = nextOfferId();
	const match = await matchOrder(user.steamId, order.code);
	expect(match.ok).toBe(true);
	await claimOrder({
		orderId: order.id,
		partner: user.steamId,
		tradeOfferId,
	});
	return { order, tradeOfferId, user };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	const models = [
		DonationModel,
		KeyPaymentModel,
		KeyPaymentOrderModel,
		KeyTradeOfferModel,
		NotificationModel,
		PaymentOrderModel,
		ProfileModel,
		TradeBotHeartbeatModel,
		TradeBotNonceModel,
	];
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retry loop
			await Promise.all(models.map((m) => m.init()));
			break;
		} catch (error) {
			if (attempt > 20) {
				throw error;
			}
			await sleep(500);
		}
	}
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/* ---------------------------------- codes --------------------------------- */

describe("codes & pricing", () => {
	test("generated codes are canonical and extracted from free text", () => {
		const code = generateOrderCode();
		expect(isOrderCode(code)).toBe(true);
		const loose = code.toLowerCase().replaceAll("-", " ");
		expect(extractOrderCodes(`hi! my code: ${loose} thanks`)).toEqual([code]);
		expect(extractOrderCodes("no code here HYPE-0000-1111")).toEqual([]);
	});

	test("yearly price for every full year; price never drops when months grow", () => {
		expect(priceInKeys(1, config)).toBe(2);
		expect(priceInKeys(3, config)).toBe(6);
		expect(priceInKeys(12, config)).toBe(20);
		expect(priceInKeys(12, { ...config, keysPerYear: null })).toBe(24);
		// shipped defaults: 1/month, 10/year → 11 months no longer cost more than 12
		const shipped = { ...config, keysPerMonth: 1, keysPerYear: 10 };
		expect(priceInKeys(11, shipped)).toBeLessThanOrEqual(
			priceInKeys(12, shipped)
		);
		expect(priceInKeys(24, shipped)).toBe(20);
		for (const c of [
			config,
			shipped,
			{ ...config, keysPerMonth: 2, keysPerYear: 10 },
			{ ...config, keysPerYear: null },
		]) {
			for (let m = 1; m < 36; m += 1) {
				expect(priceInKeys(m + 1, c)).toBeGreaterThanOrEqual(priceInKeys(m, c));
				expect(priceInKeys(m, c)).toBeLessThanOrEqual(m * c.keysPerMonth);
			}
		}
		// a yearly "discount" that is not cheaper than 12 months is ignored
		expect(
			tradebotConfigFromEnv({
				TITAN_PLUS_KEYS_PER_MONTH: 1,
				TITAN_PLUS_KEYS_PER_YEAR: 15,
			}).keysPerYear
		).toBeNull();
	});
});

/* ----------------------------- order lifecycle ---------------------------- */

describe("order lifecycle", () => {
	test("create → idempotent replay → one open order → cancel → new order", async () => {
		const user = await makeUser();
		const first = await createOrder(
			user.userId,
			{ idempotencyKey: "key-aaaaaaaa", months: 3 },
			config
		);
		expect(first.created).toBe(true);
		expect(first.order.keysRequired).toBe(6);
		expect(first.order.status).toBe("pending");
		expect(isOrderCode(first.order.code)).toBe(true);
		expect(first.order.tradeUrl).toBe(config.tradeUrl);

		const replay = await createOrder(
			user.userId,
			{ idempotencyKey: "key-aaaaaaaa", months: 3 },
			config
		);
		expect(replay).toEqual({ created: false, order: first.order });

		await expect(
			createOrder(
				user.userId,
				{ idempotencyKey: "key-bbbbbbbb", months: 1 },
				config
			)
		).rejects.toMatchObject({ code: "ORDER_OPEN", status: 409 });

		const cancelled = await cancelOrder(user.userId, first.order.id, config);
		expect(cancelled.status).toBe("cancelled");
		const second = await createOrder(user.userId, { months: 1 }, config);
		expect(second.created).toBe(true);
		expect((await getCurrentOrder(user.userId, config))?.id).toBe(
			second.order.id
		);
	});

	test("concurrent creates → exactly one open order", async () => {
		const user = await makeUser();
		const results = await Promise.allSettled(
			Array.from({ length: 6 }, (_, i) =>
				createOrder(
					user.userId,
					{ idempotencyKey: `concurrent-${i}-xxxx`, months: 1 },
					config
				)
			)
		);
		expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
		expect(
			await KeyPaymentOrderModel.countDocuments({
				open: true,
				userId: user.userId,
			})
		).toBe(1);
	});

	test("cannot cancel someone else's order (no IDOR)", async () => {
		const owner = await makeUser();
		const other = await makeUser();
		const { order } = await createOrder(owner.userId, { months: 1 }, config);
		await expect(
			cancelOrder(other.userId, order.id, config)
		).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
	});

	test("disabled feature and invalid months are rejected", async () => {
		const user = await makeUser();
		await expect(
			createOrder(user.userId, { months: 1 }, { ...config, enabled: false })
		).rejects.toMatchObject({ code: "TRADEBOT_DISABLED" });
		await expect(
			createOrder(user.userId, { months: 13 }, config)
		).rejects.toMatchObject({ code: "INVALID_MONTHS" });
	});

	test("match requires the order's partner", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		expect(await matchOrder("76561198999999999", order.code)).toEqual({
			ok: false,
			reason: "PARTNER_MISMATCH",
		});
		expect(await matchOrder(user.steamId, "HYPE-2222-2222")).toEqual({
			ok: false,
			reason: "ORDER_NOT_FOUND",
		});
		const ok = await matchOrder(user.steamId, order.code);
		expect(ok.ok && ok.order.keysRequired).toBe(2);
	});

	test("expired order: match/claim refused, job marks it expired", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const later = new Date(Date.now() + config.orderTtlMs + 3 * 60_000);
		expect(await matchOrder(user.steamId, order.code, later)).toEqual({
			ok: false,
			orderId: order.id,
			reason: "ORDER_EXPIRED",
		});
		await expect(
			claimOrder(
				{
					orderId: order.id,
					partner: user.steamId,
					tradeOfferId: nextOfferId(),
				},
				later
			)
		).rejects.toMatchObject({ code: "ORDER_NOT_CLAIMABLE" });
		expect(await expireStaleOrders(later)).toBeGreaterThanOrEqual(1);
		const doc = await KeyPaymentOrderModel.findById(order.id).lean();
		expect(doc?.status).toBe("expired");
		expect(doc?.open).toBeUndefined();
		// The user can open a new order right away.
		expect(
			(await createOrder(user.userId, { months: 1 }, config, later)).created
		).toBe(true);
	});

	test("claim is idempotent per offer and exclusive per order", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder();
		// same offer again: fine
		await claimOrder({
			orderId: order.id,
			partner: user.steamId,
			tradeOfferId,
		});
		// another offer for the same order: refused
		await expect(
			claimOrder({
				orderId: order.id,
				partner: user.steamId,
				tradeOfferId: nextOfferId(),
			})
		).rejects.toMatchObject({ code: "ORDER_NOT_CLAIMABLE" });
		await expect(
			cancelOrder(user.userId, order.id, config)
		).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE", status: 409 });
		expect((await getOfferRecord(tradeOfferId))?.state).toBe("claimed");
		expect((await listUnfulfilled()).map((o) => o.id)).toContain(order.id);
	});

	test("release re-opens the order; the released offer cannot be claimed again", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder();
		const res = await releaseOrder({
			orderId: order.id,
			reason: "STEAM_FAILED",
			tradeOfferId,
		});
		expect(res).toEqual({ released: true, status: "pending" });
		const current = await getCurrentOrder(user.userId, config);
		expect(current?.status).toBe("pending");
		expect(current?.lastDecline?.code).toBe("STEAM_FAILED");
		await expect(
			claimOrder({ orderId: order.id, partner: user.steamId, tradeOfferId })
		).rejects.toMatchObject({ code: "OFFER_ALREADY_PROCESSED" });
	});

	test("declined offers are audited, the payer is notified, and cannot be claimed", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const tradeOfferId = nextOfferId();
		await recordDecline({
			itemsToReceive: 3,
			orderId: order.id,
			partner: user.steamId,
			reason: "WRONG_COUNT",
			tradeOfferId,
		});
		expect((await getOfferRecord(tradeOfferId))?.state).toBe("declined");
		const note = await NotificationModel.findOne({
			recipientId: user.userId,
			type: "tradebot.declined",
		}).lean();
		expect(note?.message).toContain("exactly the required number");
		await expect(
			claimOrder({ orderId: order.id, partner: user.steamId, tradeOfferId })
		).rejects.toMatchObject({ code: "OFFER_ALREADY_PROCESSED" });
		// a declined offer never blocks the order: a correct new offer can still pay it
		const fresh = nextOfferId();
		await claimOrder({
			orderId: order.id,
			partner: user.steamId,
			tradeOfferId: fresh,
		});
		const done = await fulfilOrder(
			botFulfil(order.id, fresh, assets(2)),
			config
		);
		expect(done.duplicate).toBe(false);
	});
});

/* ------------------------------- fulfilment ------------------------------- */

describe("fulfilment", () => {
	test("grants months (+ first-time bonus), ledger, billing row, notification", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(3);
		const before = Date.now();
		const keys = assets(6);
		const res = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, keys),
			config
		);
		expect(res.duplicate).toBe(false);
		expect(res.payment.keys).toBe(6);
		expect(res.payment.bonusMonth).toBe(true);
		expect(res.payment.grantedMs).toBe(4 * PLUS_MONTH_MS);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime() ?? 0;
		expect(until).toBeGreaterThanOrEqual(before + 4 * PLUS_MONTH_MS);
		expect(until).toBeLessThan(Date.now() + 4 * PLUS_MONTH_MS + 1000);

		const doc = await KeyPaymentOrderModel.findById(order.id).lean();
		expect(doc?.status).toBe("fulfilled");
		expect(doc?.open).toBeUndefined();
		const payment = await PaymentOrderModel.findOne({
			polarOrderId: `tf2keys:${tradeOfferId}`,
		}).lean();
		expect(payment?.status).toBe("fulfilled");
		expect(payment?.amountCents).toBe(6 * 180);
		expect(
			await DonationModel.countDocuments({ paymentOrderId: payment?._id })
		).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "plus.renewed",
			})
		).toBe(1);
		expect((await getOfferRecord(tradeOfferId))?.state).toBe("fulfilled");
		expect(await listUnfulfilled()).not.toContainEqual(
			expect.objectContaining({ id: order.id })
		);
	});

	test("same tradeOfferId twice → one grant", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const input = botFulfil(order.id, tradeOfferId, assets(2));
		const a = await fulfilOrder(input, config);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime();
		const b = await fulfilOrder(input, config);
		expect(a.duplicate).toBe(false);
		expect(b.duplicate).toBe(true);
		expect(b.payment.id).toBe(a.payment.id);
		expect((await profileOf(user.userId))?.plusUntil?.getTime()).toBe(until);
		expect(await KeyPaymentModel.countDocuments({ tradeOfferId })).toBe(1);
	});

	test("a second offer paying an already-paid order → 409 ALREADY_FULFILLED, no second payment", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		await fulfilOrder(botFulfil(order.id, tradeOfferId, assets(2)), config);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime();
		const otherOffer = nextOfferId();
		const second = fulfilOrder(
			botFulfil(order.id, otherOffer, assets(2)),
			config
		);
		await expect(second).rejects.toMatchObject({
			code: "ALREADY_FULFILLED",
			status: 409,
		});
		expect(await KeyPaymentModel.countDocuments({ orderId: order.id })).toBe(1);
		expect(
			await KeyPaymentModel.countDocuments({ tradeOfferId: otherOffer })
		).toBe(0);
		expect((await profileOf(user.userId))?.plusUntil?.getTime()).toBe(until);
	});

	test("concurrent fulfils of the same offer → exactly one grant", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const input = botFulfil(order.id, tradeOfferId, assets(2));
		const before = Date.now();
		const results = await Promise.allSettled(
			Array.from({ length: 6 }, () => fulfilOrder(input, config))
		);
		const ok = results.filter(
			(
				r
			): r is PromiseFulfilledResult<Awaited<ReturnType<typeof fulfilOrder>>> =>
				r.status === "fulfilled"
		);
		expect(ok.length).toBe(6);
		expect(ok.filter((r) => !r.value.duplicate)).toHaveLength(1);
		expect(await KeyPaymentModel.countDocuments({ tradeOfferId })).toBe(1);
		expect(await DonationModel.countDocuments({ userId: user.userId })).toBe(1);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime() ?? 0;
		// 1 month + first-time bonus month, granted exactly once (not 0, not twice)
		expect(until).toBeGreaterThanOrEqual(before + 2 * PLUS_MONTH_MS);
		expect(until).toBeLessThan(Date.now() + 2 * PLUS_MONTH_MS + 1000);
	});

	test("wrong key count → 422, nothing granted, order stays accepted", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		for (const n of [1, 3]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			await expect(
				fulfilOrder(botFulfil(order.id, tradeOfferId, assets(n)), config)
			).rejects.toMatchObject({ code: "KEY_COUNT_MISMATCH", status: 422 });
		}
		expect((await profileOf(user.userId))?.plusUntil).toBeUndefined();
		expect((await KeyPaymentOrderModel.findById(order.id).lean())?.status).toBe(
			"accepted"
		);
	});

	test("bot cannot fulfil a pending (unclaimed) or foreign-offer order", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		await expect(
			fulfilOrder(botFulfil(order.id, nextOfferId(), assets(2)), config)
		).rejects.toMatchObject({ code: "ORDER_NOT_FULFILLABLE" });
		const claimed = await acceptedOrder(1);
		await expect(
			fulfilOrder(botFulfil(claimed.order.id, nextOfferId(), assets(2)), config)
		).rejects.toMatchObject({ code: "OFFER_ORDER_MISMATCH" });
	});

	test("admin manual fulfil of an expired order, then refund flag revokes Titan+", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 2 }, config);
		await expireStaleOrders(
			new Date(Date.now() + config.orderTtlMs + 3 * 60_000)
		);
		const adminId = new ObjectId();
		const res = await adminFulfil(
			order.id,
			adminId,
			{ note: "keys sent manually" },
			config
		);
		expect(res.payment.source).toBe("manual");
		expect(res.payment.keys).toBe(4);
		const again = await adminFulfil(
			order.id,
			adminId,
			{ note: "again" },
			config
		);
		expect(again.duplicate).toBe(true);
		expect(res.payment.tradeOfferId).toBe(`manual:${order.id}`);
		const paymentOrder = await PaymentOrderModel.findOne({
			polarOrderId: `tf2keys:${res.payment.tradeOfferId}`,
		}).lean();
		expect(paymentOrder?._id).toBeDefined();
		// staff attribution reaches the donation ledger
		const donation = await DonationModel.findOne({
			paymentOrderId: paymentOrder?._id,
		}).lean<{ grantedById?: mongoose.Types.ObjectId }>();
		expect(String(donation?.grantedById)).toBe(String(adminId));

		const flagged = await adminFlagRefund(res.payment.id, adminId, {
			note: "chargeback",
			revokePlus: true,
		});
		// what was actually removed: the whole grant minus the few ms that elapsed
		expect(flagged.refund?.revokedMs).toBeGreaterThan(
			res.payment.grantedMs - 60_000
		);
		expect(flagged.refund?.revokedMs).toBeLessThanOrEqual(
			res.payment.grantedMs
		);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime() ?? 0;
		expect(until).toBeLessThanOrEqual(Date.now() + 1000);
		// the ledger follows the refund: no donation, billing row refunded, order marked
		expect(
			await DonationModel.countDocuments({ paymentOrderId: paymentOrder?._id })
		).toBe(0);
		expect(
			(await PaymentOrderModel.findById(paymentOrder?._id).lean())?.status
		).toBe("refunded");
		expect(
			(await KeyPaymentOrderModel.findById(order.id).lean())?.refundedAt
		).toBeInstanceOf(Date);
		await expect(
			adminFlagRefund(res.payment.id, adminId, {
				note: "again",
				revokePlus: true,
			})
		).rejects.toMatchObject({ code: "ALREADY_FLAGGED" });
	});
});

/* --------------------------- review regressions --------------------------- */

const instance = () => randomBytes(16).toString("hex");

describe("trade verification (offer-1, offer-2)", () => {
	test("bot fulfil requires a Complete Steam trade and stores the trade id", async () => {
		const { order, tradeOfferId } = await acceptedOrder(1);
		for (const tradeStatus of [undefined, 0, 1, 2, 4, 10]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			await expect(
				fulfilOrder(
					botFulfil(order.id, tradeOfferId, assets(2), { tradeStatus }),
					config
				)
			).rejects.toMatchObject({ code: "TRADE_NOT_COMPLETE", status: 422 });
		}
		const ok = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		expect(ok.payment.tradeId).toBe(`9${tradeOfferId}`);
		expect(ok.payment.tradeStatus).toBe(3);
	});

	test("a Steam rollback after fulfilment reverses the payment and blocks the payer", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const before = Date.now();
		const { payment } = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		// not due right after fulfilment, due a day later
		expect(
			(await listPaymentsToVerify()).map((p) => p.tradeOfferId)
		).not.toContain(tradeOfferId);
		const tomorrow = new Date(Date.now() + 86_400_000 + 60_000);
		expect(
			(await listPaymentsToVerify(tomorrow, 1000)).map((p) => p.tradeOfferId)
		).toContain(tradeOfferId);

		expect(
			await recordTradeVerification({ tradeOfferId, tradeStatus: 3 })
		).toEqual({ reversed: false });
		// FullSupportRollback (Steam Support took the keys back)
		expect(
			await recordTradeVerification({ tradeOfferId, tradeStatus: 6 })
		).toEqual({ reversed: true });

		const doc = await KeyPaymentModel.findById(payment.id).lean();
		expect(doc?.refund?.reason).toBe("STEAM_ROLLBACK");
		expect(doc?.refund?.automatic).toBe(true);
		expect(doc?.refund?.revokedMs).toBeGreaterThan(0);
		const until = (await profileOf(user.userId))?.plusUntil?.getTime() ?? 0;
		expect(until).toBeLessThan(before + PLUS_MONTH_MS);
		const paymentOrder = await PaymentOrderModel.findOne({
			polarOrderId: `tf2keys:${tradeOfferId}`,
		}).lean();
		expect(paymentOrder?.status).toBe("refunded");
		expect(
			await DonationModel.countDocuments({ paymentOrderId: paymentOrder?._id })
		).toBe(0);
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.reversed",
			})
		).toBe(1);
		await expect(
			createOrder(user.userId, { months: 1 }, config)
		).rejects.toMatchObject({ code: "KEY_PAYMENTS_BLOCKED", status: 403 });
	});
});

describe("held offers (offer-4, held UI state)", () => {
	test("a held offer holds the order; no second payment, no manual fulfil, bot fulfils after Complete", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const heldOffer = nextOfferId();
		expect(
			await recordDecline({
				orderId: order.id,
				partner: user.steamId,
				reason: "ESCROW",
				state: "held",
				tradeOfferId: heldOffer,
			})
		).toEqual({ recorded: true, state: "held" });
		const current = await getCurrentOrder(user.userId, config);
		expect(current?.status).toBe("held");
		expect(current?.tradeOfferId).toBe(heldOffer);
		expect(current?.lastDecline?.kind).toBe("held");

		// another offer with the same code is refused and never pays the order twice
		expect(await matchOrder(user.steamId, order.code)).toEqual({
			ok: false,
			orderId: order.id,
			reason: "ORDER_HELD",
		});
		const second = await recordDecline({
			orderId: order.id,
			partner: user.steamId,
			reason: "ESCROW",
			state: "held",
			tradeOfferId: nextOfferId(),
		});
		expect(second.state).toBe("declined");
		await expect(
			cancelOrder(user.userId, order.id, config)
		).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE" });
		await expect(
			adminFulfil(
				order.id,
				new ObjectId(),
				{ note: "accepted in steam" },
				config
			)
		).rejects.toMatchObject({ code: "ORDER_HELD" });

		expect(
			(await listUnfulfilled()).find((o) => o.id === order.id)?.status
		).toBe("held");
		const res = await fulfilOrder(
			botFulfil(order.id, heldOffer, assets(2)),
			config
		);
		expect(res.duplicate).toBe(false);
		expect((await KeyPaymentOrderModel.findById(order.id).lean())?.status).toBe(
			"fulfilled"
		);
	});

	test("a held offer that fails on Steam re-opens the order", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const heldOffer = nextOfferId();
		await recordDecline({
			orderId: order.id,
			partner: user.steamId,
			reason: "ESCROW",
			state: "held",
			tradeOfferId: heldOffer,
		});
		expect(
			await releaseOrder({
				orderId: order.id,
				reason: "STEAM_FAILED",
				tradeOfferId: heldOffer,
			})
		).toEqual({ released: true, status: "pending" });
	});
});

describe("manual fulfil (backend-1)", () => {
	test("keeps the bot's claimed offer id, refuses a different one; the bot's fulfil is then a duplicate", async () => {
		const { order, tradeOfferId } = await acceptedOrder(1);
		const adminId = new ObjectId();
		await expect(
			adminFulfil(
				order.id,
				adminId,
				{ note: "wrong offer", tradeOfferId: nextOfferId() },
				config
			)
		).rejects.toMatchObject({ code: "OFFER_ORDER_MISMATCH" });
		const manual = await adminFulfil(
			order.id,
			adminId,
			{ note: "verified in trade history" },
			config
		);
		expect(manual.payment.tradeOfferId).toBe(tradeOfferId);
		expect(
			(await KeyPaymentOrderModel.findById(order.id).lean())?.tradeOfferId
		).toBe(tradeOfferId);
		const bot = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		expect(bot.duplicate).toBe(true);
		expect(bot.payment.id).toBe(manual.payment.id);
	});

	test("a claim that lands while the manual fulfil runs is not overwritten", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const tradeOfferId = nextOfferId();
		const [manual] = await Promise.all([
			adminFulfil(order.id, new ObjectId(), { note: "race" }, config),
			claimOrder({
				orderId: order.id,
				partner: user.steamId,
				tradeOfferId,
			}).catch(() => null),
		]);
		const doc = await KeyPaymentOrderModel.findById(order.id).lean();
		// whichever won, the order and the ledger agree on one offer id
		expect(doc?.tradeOfferId).toBe(manual.payment.tradeOfferId);
		expect(await KeyPaymentModel.countDocuments({ orderId: order.id })).toBe(1);
	});
});

describe("refund flag (backend-2, refund ledger)", () => {
	test("revokedMs is what was actually removed; revoke can follow a plain flag", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const { payment } = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		const adminId = new ObjectId();
		const flagged = await adminFlagRefund(payment.id, adminId, {
			note: "disputed",
			revokePlus: false,
		});
		expect(flagged.refund?.revokedMs).toBe(0);
		// lifetime in the meantime: nothing can be removed, and the ledger says so
		await ProfileModel.updateOne(
			{ userId: user.userId },
			{ $set: { plusUntil: PLUS_LIFETIME } }
		);
		const noop = await adminFlagRefund(payment.id, adminId, {
			note: "revoke",
			revokePlus: true,
		});
		expect(noop.refund?.revokedMs).toBe(0);
		await ProfileModel.updateOne(
			{ userId: user.userId },
			{ $set: { plusUntil: new Date(Date.now() + 10 * 86_400_000) } }
		);
		const revoked = await adminFlagRefund(payment.id, adminId, {
			note: "revoke",
			revokePlus: true,
		});
		// only 10 days were left: that is what was removed, not the full grant
		expect(revoked.refund?.revokedMs).toBeGreaterThan(9 * 86_400_000);
		expect(revoked.refund?.revokedMs).toBeLessThanOrEqual(10 * 86_400_000);
		await expect(
			adminFlagRefund(payment.id, adminId, { note: "again", revokePlus: true })
		).rejects.toMatchObject({ code: "ALREADY_FLAGGED" });
	});
});

describe("idempotency (backend-4)", () => {
	test("concurrent duplicates replay the original order; a reused key with other months is 422", async () => {
		const user = await makeUser();
		const results = await Promise.all(
			Array.from({ length: 5 }, () =>
				createOrder(
					user.userId,
					{ idempotencyKey: "same-key-xxxxxxxx", months: 2 },
					config
				)
			)
		);
		expect(new Set(results.map((r) => r.order.id)).size).toBe(1);
		expect(results.filter((r) => r.created)).toHaveLength(1);
		await expect(
			createOrder(
				user.userId,
				{ idempotencyKey: "same-key-xxxxxxxx", months: 12 },
				config
			)
		).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED", status: 422 });
	});
});

describe("stuck and closed orders (backend-5, stuck-accepted)", () => {
	test("admin can close a stuck accepted order; the user can order again", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const later = new Date(Date.now() + 31 * 60_000);
		expect(await countStuckOrders(later)).toBeGreaterThanOrEqual(1);
		const stuck = await adminListOrders({ stuck: true }, config, later);
		expect(stuck.items.find((o) => o.id === order.id)?.stuck).toBe(true);

		const closed = await adminFailOrder(
			order.id,
			new ObjectId(),
			"keys never arrived",
			config
		);
		expect(closed.status).toBe("failed");
		expect(closed.failureReason).toContain("keys never arrived");
		expect((await getOfferRecord(tradeOfferId))?.state).toBe("released");
		expect((await listUnfulfilled()).map((o) => o.id)).not.toContain(order.id);
		expect(
			(await createOrder(user.userId, { months: 1 }, config)).created
		).toBe(true);
		await expect(
			adminFailOrder(order.id, new ObjectId(), "again", config)
		).rejects.toMatchObject({ code: "ORDER_NOT_FAILABLE" });
	});
});

describe("decline feedback and messages (decline-feedback, misleading-messages)", () => {
	test("declines without an order id reach the payer via the code or the open order", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		await recordDecline({
			code: order.code,
			partner: user.steamId,
			reason: "INVALID_ITEM",
			tradeOfferId: nextOfferId(),
		});
		expect(
			(await getCurrentOrder(user.userId, config))?.lastDecline?.code
		).toBe("INVALID_ITEM");
		await recordDecline({
			partner: user.steamId,
			reason: "MISSING_CODE",
			tradeOfferId: nextOfferId(),
		});
		const current = await getCurrentOrder(user.userId, config);
		expect(current?.lastDecline?.code).toBe("MISSING_CODE");
		expect(current?.lastDecline?.kind).toBe("declined");
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.declined",
			})
		).toBe(2);
		// someone else's code: nothing leaks to its owner
		const stranger = await makeUser();
		await recordDecline({
			code: order.code,
			partner: stranger.steamId,
			reason: "PARTNER_MISMATCH",
			tradeOfferId: nextOfferId(),
		});
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.declined",
			})
		).toBe(2);
	});

	test("closed orders explain why: expired, cancelled, already paid", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const later = new Date(Date.now() + config.orderTtlMs + 3 * 60_000);
		expect(await matchOrder(user.steamId, order.code, later)).toEqual({
			ok: false,
			orderId: order.id,
			reason: "ORDER_EXPIRED",
		});
		await cancelOrder(user.userId, order.id, config);
		expect(await matchOrder(user.steamId, order.code)).toMatchObject({
			reason: "ORDER_CANCELLED",
		});
		const paid = await acceptedOrder(1);
		await fulfilOrder(
			botFulfil(paid.order.id, paid.tradeOfferId, assets(2)),
			config
		);
		expect(await matchOrder(paid.user.steamId, paid.order.code)).toMatchObject({
			reason: "ORDER_ALREADY_PAID",
		});
		expect(DECLINE_MESSAGES.REAL_TIME_TRADE).toBeDefined();
		expect(DECLINE_MESSAGES.CONFIRMATION_REQUIRED).toBeDefined();
	});

	test("a release is labelled as a failed trade and notifies the payer", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		await releaseOrder({
			orderId: order.id,
			reason: "STEAM_FAILED",
			tradeOfferId,
		});
		const current = await getCurrentOrder(user.userId, config);
		expect(current?.lastDecline?.kind).toBe("released");
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.released",
			})
		).toBe(1);
	});
});

describe("who may pay (lifetime, returning subscribers, display)", () => {
	test("lifetime Titan+ users cannot create a key order", async () => {
		const user = await makeUser({ plusUntil: PLUS_LIFETIME });
		await expect(
			createOrder(user.userId, { months: 1 }, config)
		).rejects.toMatchObject({ code: "PLUS_LIFETIME", status: 409 });
	});

	test("returning subscribers get no bonus month; first-timers see it on the order", async () => {
		const returning = await makeUser({
			plusUntil: new Date(Date.now() - 86_400_000),
		});
		const { order } = await createOrder(
			returning.userId,
			{ months: 1 },
			config
		);
		const tradeOfferId = nextOfferId();
		await claimOrder({
			orderId: order.id,
			partner: returning.steamId,
			tradeOfferId,
		});
		const res = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		expect(res.payment.bonusMonth).toBe(false);
		expect(res.payment.grantedMs).toBe(PLUS_MONTH_MS);
		expect((await getCurrentOrder(returning.userId, config))?.bonusMonth).toBe(
			false
		);

		const first = await acceptedOrder(1);
		await fulfilOrder(
			botFulfil(first.order.id, first.tradeOfferId, assets(2)),
			config
		);
		const shown = await getCurrentOrder(first.user.userId, {
			...config,
			botSteamId: "76561198000000002",
		});
		expect(shown?.bonusMonth).toBe(true);
		// after a bot rotation the order shows the current bot, matching the trade link
		expect(shown?.botSteamId).toBe("76561198000000002");
	});
});

describe("bot credential abuse limits (backend-blindly-trusts-bot)", () => {
	test("asset ids already paid are refused", async () => {
		const a = await acceptedOrder(1);
		const keys = assets(2);
		await fulfilOrder(botFulfil(a.order.id, a.tradeOfferId, keys), config);
		const b = await acceptedOrder(1);
		await expect(
			fulfilOrder(botFulfil(b.order.id, b.tradeOfferId, keys), config)
		).rejects.toMatchObject({ code: "ASSETS_ALREADY_PAID", status: 409 });
	});

	test("bot fulfils are capped per hour", async () => {
		const recent = await KeyPaymentModel.countDocuments({
			createdAt: { $gt: new Date(Date.now() - 3_600_000) },
			source: "bot",
		});
		const { order, tradeOfferId } = await acceptedOrder(1);
		await expect(
			fulfilOrder(botFulfil(order.id, tradeOfferId, assets(2)), {
				...config,
				maxBotFulfilsPerHour: recent,
			})
		).rejects.toMatchObject({ code: "FULFIL_RATE_LIMITED", status: 429 });
	});
});

describe("bot heartbeat and lease (alerting, single instance)", () => {
	test("orders need a live, unpaused bot; one instance holds the lease", async () => {
		await TradeBotHeartbeatModel.deleteMany({});
		const live = { ...config, heartbeatMaxAgeMs: 5 * 60_000 };
		const user = await makeUser();
		await expect(
			createOrder(user.userId, { months: 1 }, live)
		).rejects.toMatchObject({ code: "BOT_OFFLINE", status: 503 });

		const a = instance();
		const b = instance();
		await recordHeartbeat({ healthy: true, instanceId: a, paused: true });
		await expect(
			createOrder(user.userId, { months: 1 }, live)
		).rejects.toMatchObject({ code: "BOT_OFFLINE" });
		await recordHeartbeat({
			healthy: true,
			instanceId: a,
			inventoryKeys: 3,
			paused: false,
		});
		expect((await createOrder(user.userId, { months: 1 }, live)).created).toBe(
			true
		);

		await expect(
			recordHeartbeat({ healthy: true, instanceId: b, paused: false })
		).rejects.toMatchObject({ code: "LEASE_HELD", status: 409 });
		await releaseLease(a);
		await recordHeartbeat({ healthy: true, instanceId: b, paused: false });
		await expect(
			recordHeartbeat({ healthy: true, instanceId: a, paused: false })
		).rejects.toMatchObject({ code: "LEASE_HELD" });
		await releaseLease(b);
	});
});

/* --------------------------------- bot auth -------------------------------- */

function signedRequest(
	method: string,
	path: string,
	body: string,
	opts: {
		hmac?: string;
		nonce?: string;
		timestamp?: number;
		token?: string;
	} = {}
): Request {
	const timestamp = String(opts.timestamp ?? Date.now());
	const nonce = opts.nonce ?? randomBytes(16).toString("hex");
	const signature = signCanonical(
		opts.hmac ?? HMAC,
		canonicalRequest({ body, method, nonce, path, timestamp })
	);
	return new Request(`http://localhost${path}`, {
		body: method === "GET" ? undefined : body,
		headers: {
			authorization: `Bearer ${opts.token ?? TOKEN}`,
			"content-type": "application/json",
			"x-bot-nonce": nonce,
			"x-bot-signature": signature,
			"x-bot-timestamp": timestamp,
		},
		method,
	});
}

function authApp(nonces: NonceStore, cfg: TradebotConfig = config) {
	const app = new Hono();
	app.use("/bot/*", botAuth({ nonces, secrets: () => botApiSecrets(cfg) }));
	app.post("/bot/echo", async (c) => c.json(await c.req.json()));
	app.get("/bot/ping", (c) => c.json({ ok: true }));
	return app;
}

const memoryNonces = (): NonceStore => {
	const seen = new Set<string>();
	return {
		consume(nonce) {
			if (seen.has(nonce)) {
				return Promise.resolve(false);
			}
			seen.add(nonce);
			return Promise.resolve(true);
		},
	};
};

const codeOf = async (res: Response) =>
	((await res.json()) as { error?: { code: string } }).error?.code;

describe("bot auth", () => {
	test("shared signing test vector (mirrored in apps/trade-bot)", () => {
		const canonical = canonicalRequest({
			body: '{"a":1}',
			method: "post",
			nonce: "00112233445566778899aabbccddeeff",
			path: "/api/tradebot/bot/fulfil",
			timestamp: "1700000000000",
		});
		expect(canonical).toBe(
			`1700000000000\n00112233445566778899aabbccddeeff\nPOST\n/api/tradebot/bot/fulfil\n${sha256Hex('{"a":1}')}`
		);
		expect(signCanonical("test-secret", canonical)).toBe(
			"543ddb6d356f55123c9db253fd4a1131a133aa94148a56c6123f84e691fe3360"
		);
		expect(tokenMatches(TOKEN, sha256Hex(TOKEN))).toBe(true);
		expect(tokenMatches(`${TOKEN}x`, sha256Hex(TOKEN))).toBe(false);
	});

	test("valid signed GET and POST pass; body is still readable", async () => {
		const app = authApp(memoryNonces());
		const get = await app.request(signedRequest("GET", "/bot/ping?x=1", ""));
		expect(get.status).toBe(200);
		const post = await app.request(
			signedRequest("POST", "/bot/echo", '{"hello":"world"}')
		);
		expect(post.status).toBe(200);
		expect(await post.json()).toEqual({ hello: "world" });
	});

	test("missing or wrong bearer token → 401", async () => {
		const app = authApp(memoryNonces());
		const wrong = await app.request(
			signedRequest("GET", "/bot/ping", "", { token: "nope-nope-nope" })
		);
		expect(wrong.status).toBe(401);
		expect(await codeOf(wrong)).toBe("BOT_UNAUTHORIZED");
		const none = await app.request(
			new Request("http://localhost/bot/ping", { method: "GET" })
		);
		expect(none.status).toBe(401);
	});

	test("wrong HMAC key, tampered body or tampered path → 401", async () => {
		const app = authApp(memoryNonces());
		const badKey = await app.request(
			signedRequest("GET", "/bot/ping", "", {
				hmac: "another-secret-another-secret-xx",
			})
		);
		expect(await codeOf(badKey)).toBe("BOT_BAD_SIGNATURE");

		const req = signedRequest("POST", "/bot/echo", '{"keys":["1"]}');
		const tampered = new Request(req.url, {
			body: '{"keys":["1","2"]}',
			headers: req.headers,
			method: "POST",
		});
		const res = await app.request(tampered);
		expect(res.status).toBe(401);
		expect(await codeOf(res)).toBe("BOT_BAD_SIGNATURE");

		const signedForPing = signedRequest("GET", "/bot/ping", "");
		const moved = new Request("http://localhost/bot/ping?admin=1", {
			headers: signedForPing.headers,
		});
		expect(await codeOf(await app.request(moved))).toBe("BOT_BAD_SIGNATURE");
	});

	test("timestamp skew > 5 minutes → 401", async () => {
		const app = authApp(memoryNonces());
		for (const skew of [-6 * 60_000, 6 * 60_000]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			const res = await app.request(
				signedRequest("GET", "/bot/ping", "", { timestamp: Date.now() + skew })
			);
			expect(res.status).toBe(401);
			expect(await codeOf(res)).toBe("BOT_STALE_REQUEST");
		}
	});

	test("replayed nonce → 401 (Mongo nonce store)", async () => {
		const app = authApp(mongoNonceStore);
		const nonce = randomBytes(16).toString("hex");
		const timestamp = Date.now();
		const first = await app.request(
			signedRequest("POST", "/bot/echo", "{}", { nonce, timestamp })
		);
		expect(first.status).toBe(200);
		const replay = await app.request(
			signedRequest("POST", "/bot/echo", "{}", { nonce, timestamp })
		);
		expect(replay.status).toBe(401);
		expect(await codeOf(replay)).toBe("BOT_REPLAYED");
	});

	test("bot API disabled without secrets → 503", async () => {
		const app = authApp(memoryNonces(), {
			...config,
			hmacSecrets: [],
			tokenSha256s: [],
		});
		const res = await app.request(signedRequest("GET", "/bot/ping", ""));
		expect(res.status).toBe(503);
	});

	test("TRADEBOT_ENABLED=false is a kill switch: valid credentials get 503", async () => {
		const off = tradebotConfigFromEnv({
			TRADEBOT_API_TOKEN_SHA256: sha256Hex(TOKEN),
			TRADEBOT_BOT_STEAMID: config.botSteamId,
			TRADEBOT_ENABLED: false,
			TRADEBOT_HMAC_SECRET: HMAC,
			TRADEBOT_TRADE_URL: config.tradeUrl,
		});
		expect(off.configured).toBe(true);
		const app = authApp(memoryNonces(), off);
		const res = await app.request(signedRequest("GET", "/bot/ping", ""));
		expect(res.status).toBe(503);
		expect(await codeOf(res)).toBe("BOT_API_DISABLED");
		expect(publicConfig(off).mode).toBe("paused");
		expect(publicConfig({ ...off, configured: false }).mode).toBe("manual");
	});

	test("secret rotation: old and new token/HMAC pairs both pass", async () => {
		const NEW_TOKEN = "new-bot-token-for-tests-0123456789abcd";
		const NEW_HMAC = "new-hmac-secret-for-tests-0123456789abcdef";
		const rotating = tradebotConfigFromEnv({
			TRADEBOT_API_TOKEN_SHA256: `${sha256Hex(NEW_TOKEN)},${sha256Hex(TOKEN)}`,
			TRADEBOT_BOT_STEAMID: config.botSteamId,
			TRADEBOT_ENABLED: true,
			TRADEBOT_HMAC_SECRET: `${NEW_HMAC},${HMAC}`,
			TRADEBOT_TRADE_URL: config.tradeUrl,
		});
		const app = authApp(memoryNonces(), rotating);
		const oldPair = await app.request(signedRequest("GET", "/bot/ping", ""));
		const newPair = await app.request(
			signedRequest("GET", "/bot/ping", "", {
				hmac: NEW_HMAC,
				token: NEW_TOKEN,
			})
		);
		expect([oldPair.status, newPair.status]).toEqual([200, 200]);
	});
});
