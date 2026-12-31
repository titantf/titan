// Trade bot offers: the Steam trade check, held offers, and what the payer
// reads after a decline.
import { describe, expect, spyOn, test } from "bun:test";
import {
	DonationModel,
	KeyPaymentModel,
	KeyPaymentOrderModel,
	NotificationModel,
	PaymentOrderModel,
	PLUS_MONTH_MS,
} from "@hype/db";

import {
	listUnfulfilled,
	matchOrder,
	recordDecline,
	releaseOrder,
} from "./bot-orders";
import { fulfilOrder } from "./fulfil";
import { DECLINE_MESSAGES } from "./messages";
import { cancelOrder, createOrder, getCurrentOrder } from "./orders";
import { listPaymentsToVerify } from "./payments-verify";
import { adminFulfil, recordTradeVerification } from "./refunds";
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

/** The database stops answering right when the player is told. */
const failNextNotice = () =>
	spyOn(NotificationModel, "create").mockImplementationOnce((() =>
		Promise.reject(new Error("connection lost"))) as never);

type UserId = Awaited<ReturnType<typeof makeUser>>["userId"];

const noticesOf = (recipientId: UserId, type: string) =>
	NotificationModel.countDocuments({ recipientId, type });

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

	test("a reversal whose notice fails takes nothing back yet; the next look does both, once", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder(1);
		const { payment } = await fulfilOrder(
			botFulfil(order.id, tradeOfferId, assets(2)),
			config
		);
		const plusUntil = (await profileOf(user.userId))?.plusUntil?.getTime();
		const report = { tradeOfferId, tradeStatus: 6 };
		const tomorrow = new Date(Date.now() + 86_400_000 + 60_000);
		const broken = failNextNotice();
		try {
			await expect(recordTradeVerification(report, tomorrow)).rejects.toThrow(
				"connection lost"
			);
		} finally {
			broken.mockRestore();
		}
		const untouched = await KeyPaymentModel.findById(payment.id).lean();
		expect(untouched?.refund?.flaggedAt).toBeUndefined();
		expect((await profileOf(user.userId))?.plusUntil?.getTime()).toBe(
			plusUntil
		);
		// Still due at once, not only a day later.
		expect(
			(await listPaymentsToVerify(tomorrow, 1000)).map((p) => p.tradeOfferId)
		).toContain(tradeOfferId);

		expect(await recordTradeVerification(report)).toEqual({ reversed: true });
		// The bot asks again when the answer was lost: no second notice.
		expect(await recordTradeVerification(report)).toEqual({ reversed: true });
		const reversed = await KeyPaymentModel.findById(payment.id).lean();
		expect(reversed?.refund?.revokedMs).toBeGreaterThan(0);
		expect(await noticesOf(user.userId, "tradebot.reversed")).toBe(1);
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

	test("a report that stops halfway is repeated and still tells the payer, once", async () => {
		for (const state of ["declined", "held"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential cases
			const user = await makeUser();
			const { order } = await createOrder(user.userId, { months: 1 }, config);
			const report = {
				orderId: order.id,
				partner: user.steamId,
				reason: "ESCROW",
				state,
				tradeOfferId: nextOfferId(),
			};
			const broken = failNextNotice();
			try {
				await expect(recordDecline(report)).rejects.toThrow("connection lost");
			} finally {
				broken.mockRestore();
			}
			const before = await getCurrentOrder(user.userId, config);
			expect(before?.status).toBe("pending");
			expect(before?.lastDecline).toBeNull();

			expect(await recordDecline(report)).toEqual({ recorded: true, state });
			expect(await recordDecline(report)).toEqual({ recorded: true, state });
			const after = await getCurrentOrder(user.userId, config);
			expect(after?.lastDecline?.code).toBe("ESCROW");
			expect(await noticesOf(user.userId, "tradebot.declined")).toBe(1);
		}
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
