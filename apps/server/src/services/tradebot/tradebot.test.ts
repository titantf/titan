// Trade bot orders: lifecycle, idempotency, stuck orders and who may pay.
// Fulfilment: tradebot-fulfil.test.ts. Offers and declines:
// tradebot-offers.test.ts. Bot sign-in and lease: tradebot-bot.test.ts.
// Runs against the local replica set in a throwaway database.
import { describe, expect, test } from "bun:test";
import {
	KeyPaymentOrderModel,
	NotificationModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
} from "@hype/db";

import { adminListOrders } from "./admin-lists";
import {
	claimOrder,
	getOfferRecord,
	listUnfulfilled,
	matchOrder,
	recordDecline,
	releaseOrder,
} from "./bot-orders";
import { isOrderCode } from "./code";
import { fulfilOrder } from "./fulfil";
import {
	cancelOrder,
	countStuckOrders,
	createOrder,
	expireStaleOrders,
	getCurrentOrder,
} from "./orders";
import { adminFailOrder } from "./refunds";
import {
	acceptedOrder,
	assets,
	botFulfil,
	config,
	makeUser,
	nextOfferId,
	ObjectId,
	registerTradebotSuite,
} from "./tradebot.fixtures";

registerTradebotSuite();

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
		// Pressed twice, or the first answer was lost: it is cancelled, no error.
		expect(await cancelOrder(user.userId, first.order.id, config)).toEqual(
			cancelled
		);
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
		expect(note?.message).toContain("exactly the items of your order");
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
		// Without the id of who closed it: the player gets this too.
		expect(closed.failureReason).toBe("keys never arrived");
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
