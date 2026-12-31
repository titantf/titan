// Trade bot fulfilment: one grant per trade offer (also under concurrency),
// manual fulfilment, the refund flag and the limits on the bot.
import { describe, expect, test } from "bun:test";
import {
	DonationModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	type mongoose,
	NotificationModel,
	PaymentOrderModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	ProfileModel,
} from "@hype/db";

import { claimOrder, getOfferRecord, listUnfulfilled } from "./bot-orders";
import { fulfilOrder } from "./fulfil";
import { claimSentOffer } from "./order-offers";
import { cancelOrder, createOrder, expireStaleOrders } from "./orders";
import { listPaymentsToVerify } from "./payments-verify";
import {
	adminFlagRefund,
	adminFulfil,
	recordTradeVerification,
} from "./refunds";
import { listTradeCases } from "./trade-cases";
import { TRADE_STATUS } from "./trade-states";
import {
	acceptedOrder,
	assets,
	botFulfil,
	config,
	makeUser,
	nextOfferId,
	ObjectId,
	profileOf,
	registerTradebotSuite,
} from "./tradebot.fixtures";

registerTradebotSuite();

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

	test("the order's time runs out while the accepted trade is on its way: still paid, once", async () => {
		const { order, tradeOfferId } = await acceptedOrder(1);
		await expireStaleOrders(
			new Date(Date.now() + config.orderTtlMs + 60 * 60_000)
		);
		expect(await listUnfulfilled()).toContainEqual(
			expect.objectContaining({ id: order.id, tradeOfferId })
		);
		const input = botFulfil(order.id, tradeOfferId, assets(2));
		const results = [
			await fulfilOrder(input, config),
			await fulfilOrder(input, config),
		];
		expect(results.map((r) => r.duplicate)).toEqual([false, true]);
		expect(await KeyPaymentModel.countDocuments({ orderId: order.id })).toBe(1);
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

	test("another admin fulfils the order of an admin", async () => {
		const admin = await makeUser();
		const { order } = await createOrder(admin.userId, { months: 1 }, config);
		await expect(
			adminFulfil(order.id, admin.userId, { note: "keys received" }, config)
		).rejects.toMatchObject({ code: "ORDER_OWN", status: 403 });
		expect(await KeyPaymentModel.countDocuments({ orderId: order.id })).toBe(0);
		expect((await KeyPaymentOrderModel.findById(order.id).lean())?.status).toBe(
			"pending"
		);
		const { payment } = await adminFulfil(
			order.id,
			new ObjectId(),
			{ note: "keys received" },
			config
		);
		expect(payment.source).toBe("manual");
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

describe("a cancelled order the player still paid", () => {
	test("reported more than a day late: staff pay it out, once; the bot cannot", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, { months: 1 }, config);
		const tradeOfferId = nextOfferId();
		// the bot's offer is on Steam when the player cancels
		await KeyPaymentOrderModel.updateOne(
			{ _id: order.id },
			{
				$set: {
					botOffer: { offerIds: [tradeOfferId], state: "sent", tradeOfferId },
				},
			}
		);
		await cancelOrder(user.userId, order.id, config);
		const late = new Date(Date.parse(order.expiresAt) + 25 * 3_600_000);
		expect(
			await claimSentOffer({ orderId: order.id, tradeOfferId }, late)
		).toEqual({ result: "extra" });
		expect((await profileOf(user.userId))?.plusUntil).toBeUndefined();
		const heldCases = async () =>
			(await listTradeCases("held", String(user.userId))).cases;
		expect(await heldCases()).toMatchObject([
			{ orderId: order.id, reason: "PAID_LATE", tradeOfferId },
		]);

		await expect(
			fulfilOrder(botFulfil(order.id, tradeOfferId, assets(2)), config)
		).rejects.toMatchObject({ code: "ORDER_NOT_FULFILLABLE" });

		const byStaff = () =>
			adminFulfil(
				order.id,
				new ObjectId(),
				{ note: "seen in the trade history", tradeOfferId },
				config
			);
		const paid = await byStaff();
		expect(paid.duplicate).toBe(false);
		expect(paid.payment.tradeOfferId).toBe(tradeOfferId);
		expect((await byStaff()).duplicate).toBe(true);
		expect(await KeyPaymentModel.countDocuments({ orderId: order.id })).toBe(1);
		expect((await KeyPaymentOrderModel.findById(order.id).lean())?.status).toBe(
			"fulfilled"
		);
		expect((await getOfferRecord(tradeOfferId))?.state).toBe("fulfilled");
		// paid out: no longer a case for staff
		expect(await heldCases()).toEqual([]);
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

describe("refund flag and Steam", () => {
	test("another admin flags the payment of an admin", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const { payment } = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		await expect(
			adminFlagRefund(payment.id, user.userId, {
				note: "keys returned",
				revokePlus: false,
			})
		).rejects.toMatchObject({ code: "PAYMENT_OWN", status: 403 });
		const doc = await KeyPaymentModel.findById(payment.id).lean();
		expect(doc?.refund?.flaggedAt).toBeUndefined();
	});

	test("a payment flagged with nothing taken back is still read on Steam, until it is reversed", async () => {
		const { order, tradeOfferId } = await acceptedOrder(1);
		const { payment } = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		await adminFlagRefund(payment.id, new ObjectId(), {
			note: "disputed",
			revokePlus: false,
		});
		const isDue = async (days: number) =>
			(
				await listPaymentsToVerify(
					new Date(Date.now() + days * 86_400_000 + 60_000),
					1000
				)
			).some((p) => p.tradeOfferId === tradeOfferId);
		expect(await isDue(1)).toBe(true);
		expect(
			await recordTradeVerification({
				tradeOfferId,
				tradeStatus: TRADE_STATUS.FullSupportRollback,
			})
		).toEqual({ reversed: true });
		const doc = await KeyPaymentModel.findById(payment.id).lean();
		expect(doc?.refund).toMatchObject({
			automatic: true,
			note: "disputed",
			reason: "STEAM_ROLLBACK",
		});
		expect(doc?.refund?.revokedMs).toBeGreaterThan(0);
		expect(await isDue(2)).toBe(false);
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
