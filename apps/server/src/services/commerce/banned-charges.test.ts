// The banned-charge backstop on the Polar webhook path: a charge or renewal
// of a banned player is recorded once, logged and sent to every admin, and
// nothing here calls Polar.
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";

import type {
	PolarFulfilment,
	PolarSubscription,
	SubscriptionEvent,
} from "@hype/auth/lib/polar-hooks";
import { BannedChargeModel, NotificationModel, UserModel } from "@hype/db";

import { runStopBannedRenewals } from "../../jobs/pkg-commerce";
import { withBannedChargeBackstop } from "./banned-charges";
import {
	DAY,
	FakePolar,
	makeBanTarget,
	resetRenewalFixtures,
} from "./renewal-stop-testing";
import { polarOrder, setupTestDb } from "./test-helpers";
import type { ObjectId } from "./types";

setupTestDb("banned_charges");

const IDS = { giftcard: "prod_gc", titanPlus: "prod_plus" };

/** The normal fulfilment, faked: it only counts what it was given. */
function fakeFulfilment(fail?: Error) {
	const calls: string[] = [];
	const inner: PolarFulfilment = {
		orderPaid: (order) => {
			calls.push(`order:${order.id}`);
			return fail ? Promise.reject(fail) : Promise.resolve();
		},
		orderRefunded: () => Promise.resolve(),
		subscriptionChanged: (sub, event) => {
			calls.push(`${event}:${sub.id}`);
			return Promise.resolve();
		},
	};
	return { calls, hooks: withBannedChargeBackstop(inner, IDS) };
}

const renewal = (userId: ObjectId, fields: Record<string, unknown> = {}) =>
	polarOrder(userId, {
		billingReason: "subscription_cycle",
		netAmount: 499,
		productId: IDS.titanPlus,
		subscriptionId: `sub_${String(userId)}`,
		...fields,
	});

function subscription(
	userId: ObjectId,
	fields: Record<string, unknown> = {}
): PolarSubscription {
	return {
		cancelAtPeriodEnd: false,
		currentPeriodEnd: new Date(Date.now() + 20 * DAY),
		customer: { externalId: String(userId) },
		id: `sub_${String(userId)}`,
		productId: IDS.titanPlus,
		status: "active",
		...fields,
	} as unknown as PolarSubscription;
}

const banned = (fields: Record<string, unknown> = {}) =>
	makeBanTarget({ banReason: "cheating", banned: true, ...fields });

const rowsOf = (userId: ObjectId) =>
	BannedChargeModel.find({ userId }).sort({ createdAt: 1 }).lean();

const staffNotes = () =>
	NotificationModel.find({ type: "commerce.banned-charge" }).lean();

let staffId: ObjectId;
let fetchSpy: ReturnType<typeof spyOn>;
beforeEach(async () => {
	await resetRenewalFixtures();
	await Promise.all([
		BannedChargeModel.deleteMany({}),
		NotificationModel.deleteMany({}),
	]);
	const staff = await UserModel.create({
		email: `staff${Date.now()}@test.invalid`,
		name: "staff",
		role: "admin",
	});
	staffId = staff._id as ObjectId;
	fetchSpy = spyOn(globalThis, "fetch");
});

afterEach(() => {
	// Nothing on this path may reach Polar (or anything else over HTTP).
	expect(fetchSpy).not.toHaveBeenCalled();
	fetchSpy.mockRestore();
});

describe("order.paid", () => {
	test("a renewal of a permanently banned player is flagged for refund and cancel, once", async () => {
		const { userId } = await banned();
		const { calls, hooks } = fakeFulfilment();
		const order = renewal(userId);
		await hooks.orderPaid(order);
		await hooks.orderPaid(order); // Polar redelivers
		await Promise.all([hooks.orderPaid(order), hooks.orderPaid(order)]);

		// The normal fulfilment still ran for every delivery (it is idempotent).
		expect(calls).toHaveLength(4);
		const rows = await rowsOf(userId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			actions: ["refund", "cancel"],
			amountCents: 499,
			banEndsAt: null,
			billingReason: "subscription_cycle",
			key: `order:${order.id}`,
			polarOrderId: order.id,
			polarSubscriptionId: `sub_${String(userId)}`,
			source: "order.paid",
			status: "open",
		});
		const notes = await staffNotes();
		expect(notes).toHaveLength(1);
		expect(String(notes[0]?.recipientId)).toBe(String(staffId));
		expect(notes[0]?.payload).toMatchObject({
			href: `/admin/users/${String(userId)}/economy`,
		});
		expect(notes[0]?.message).toContain(`refund order ${order.id}`);
		expect(notes[0]?.message).toContain(
			`cancel subscription sub_${String(userId)}`
		);
	});

	test("a one-time order of a player banned for a while is flagged for refund only", async () => {
		const banEnds = new Date(Date.now() + 3 * DAY);
		const { userId } = await banned({ banExpires: banEnds });
		const { hooks } = fakeFulfilment();
		await hooks.orderPaid(polarOrder(userId, { productId: IDS.giftcard }));
		const rows = await rowsOf(userId);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.actions).toEqual(["refund"]);
		expect(rows[0]?.banEndsAt?.getTime()).toBe(banEnds.getTime());
	});

	test("players who are not banned, or whose ban is over, are left alone", async () => {
		const clean = await makeBanTarget();
		const over = await banned({ banExpires: new Date(Date.now() - DAY) });
		const { calls, hooks } = fakeFulfilment();
		await hooks.orderPaid(renewal(clean.userId));
		await hooks.orderPaid(renewal(over.userId));
		expect(calls).toHaveLength(2);
		expect(await BannedChargeModel.countDocuments()).toBe(0);
		expect(await staffNotes()).toHaveLength(0);
	});

	test("a $0 order charged nothing, so nothing is flagged", async () => {
		const { userId } = await banned();
		const { hooks } = fakeFulfilment();
		await hooks.orderPaid(renewal(userId, { netAmount: 0, totalAmount: 0 }));
		expect(await rowsOf(userId)).toHaveLength(0);
	});

	test("a failed fulfilment fails the webhook before the check, so Polar redelivers both", async () => {
		const { userId } = await banned();
		const { hooks } = fakeFulfilment(new Error("db down"));
		await expect(hooks.orderPaid(renewal(userId))).rejects.toThrow("db down");
		expect(await rowsOf(userId)).toHaveLength(0);
	});
});

describe("subscription events", () => {
	const deliver = async (
		sub: PolarSubscription,
		event: SubscriptionEvent = "active"
	) => {
		const { calls, hooks } = fakeFulfilment();
		await hooks.subscriptionChanged(sub, event);
		expect(calls).toEqual([`${event}:${sub.id}`]);
	};

	test("a banned player's Titan+ that is active and set to renew is flagged for cancel, once per period", async () => {
		const { userId } = await banned();
		const sub = subscription(userId);
		await deliver(sub);
		await deliver(sub);
		const rows = await rowsOf(userId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({
			actions: ["cancel"],
			polarSubscriptionId: sub.id,
			source: "subscription",
			status: "open",
		});
		expect(await staffNotes()).toHaveLength(1);
	});

	test("already set to end, another product, a non-active event or no ban: nothing is flagged", async () => {
		const { userId } = await banned();
		const clean = await makeBanTarget();
		await deliver(subscription(userId, { cancelAtPeriodEnd: true }));
		await deliver(subscription(userId, { productId: "prod_other" }));
		await deliver(subscription(userId), "canceled");
		await deliver(subscription(userId), "revoked");
		await deliver(subscription(clean.userId));
		expect(await BannedChargeModel.countDocuments()).toBe(0);
	});
});

describe("the renewal-stop job", () => {
	test("alerts staff while a banned charge is open, and stops once it is resolved", async () => {
		const { userId } = await banned();
		const { hooks } = fakeFulfilment();
		await hooks.orderPaid(renewal(userId));
		const alerts: { data?: Record<string, unknown>; kind: string }[] = [];
		const ctx = {
			alert: (kind: string, _m: string, data?: Record<string, unknown>) => {
				alerts.push({ data, kind });
				return Promise.resolve();
			},
			log: () => undefined,
			signal: new AbortController().signal,
		};
		const polar = new FakePolar();
		expect(await runStopBannedRenewals(ctx, polar)).toMatchObject({
			bannedCharges: 1,
		});
		expect(alerts.map((a) => a.kind)).toEqual(["banned-charges-open"]);
		expect(alerts[0]?.data?.open).toEqual([
			expect.objectContaining({ userId: String(userId) }),
		]);

		await BannedChargeModel.updateMany({}, { $set: { status: "resolved" } });
		alerts.length = 0;
		expect(await runStopBannedRenewals(ctx, polar)).toMatchObject({
			bannedCharges: 0,
		});
		expect(alerts).toEqual([]);
		expect(polar.ends()).toEqual([]);
	});
});
