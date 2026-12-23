// Polar subscription webhooks → PlusSubscription state; a revocation takes
// back the unused part of the period exactly once (redeliveries and later
// active/canceled events grant nothing back), and a late, older event never
// moves the row backwards.
import { describe, expect, test } from "bun:test";

import type {
	PolarSubscription,
	SubscriptionEvent,
} from "@hype/auth/lib/polar-hooks";
import {
	mongoose,
	PaymentOrderModel,
	PLUS_MONTH_MS,
	PlusSubscriptionModel,
} from "@hype/db";

import { handleOrderPaid, handleSubscription } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import {
	makeUser,
	type Oid,
	polarOrder,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("polar_subscription");

const IDS = {
	exchange: "prod_ex",
	expPack: "prod_exp",
	giftcard: "prod_gc",
	titanPlus: "prod_plus",
};
const DAY = 24 * 3600 * 1000;
/** Tolerance for "now" moving between the call and the assertion. */
const SLACK = 60_000;

function subscription(
	userId: Oid | null,
	fields: Record<string, unknown> = {}
): PolarSubscription {
	return {
		cancelAtPeriodEnd: false,
		currentPeriodEnd: new Date(Date.now() + 10 * DAY),
		currentPeriodStart: new Date(Date.now() - 21 * DAY),
		customer: { externalId: userId ? String(userId) : null },
		id: `sub_${new mongoose.Types.ObjectId().toHexString()}`,
		productId: IDS.titanPlus,
		status: "active",
		...fields,
	} as unknown as PolarSubscription;
}

/** The payment of `sub`'s current period (or of `createdAt`). */
const paymentFor = (
	sub: PolarSubscription,
	userId: Oid,
	createdAt: Date = sub.currentPeriodStart
) =>
	PaymentOrderModel.create({
		amountCents: 239,
		createdAt,
		currency: "usd",
		fulfilment: { grantedMs: PLUS_MONTH_MS },
		polarCustomerId: "cus_test",
		polarOrderId: `ord_${new mongoose.Types.ObjectId().toHexString()}`,
		polarProductId: IDS.titanPlus,
		polarSubscriptionId: sub.id,
		productName: "Titan+",
		slug: "titan-plus",
		status: "fulfilled",
		userId,
	});

/** A user whose Titan+ runs `days` from now. */
const plusUser = (days: number) =>
	makeUser({}, { plusUntil: new Date(Date.now() + days * DAY) });

const plusUntilMs = async (userId: Oid) =>
	(await profileOf(userId))?.plusUntil?.getTime() ?? 0;

const rowOf = (id: string) =>
	PlusSubscriptionModel.findOne({ polarSubscriptionId: id }).lean();

/** `sub` as Polar sends it after a change at `modifiedAt`. */
const at = (
	sub: PolarSubscription,
	modifiedAt: Date,
	fields: Record<string, unknown> = {}
) => ({ ...sub, modifiedAt, ...fields }) as unknown as PolarSubscription;

describe("handleSubscription", () => {
	test("active → upserted subscription row, no Plus change", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const sub = subscription(userId);
		await handleSubscription(sub, "active", IDS);
		const row = await PlusSubscriptionModel.findOne({
			polarSubscriptionId: sub.id,
		}).lean();
		expect(row?.status).toBe("active");
		expect(String(row?.userId)).toBe(String(userId));
		expect(row?.revokedAt ?? null).toBeNull();
		expect(await plusUntilMs(userId)).toBe(before);
	});

	test("revoked shortens plusUntil by the remaining period — once, even when redelivered", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const sub = subscription(userId);
		await paymentFor(sub, userId);
		await handleSubscription(sub, "active", IDS);
		await handleSubscription(sub, "revoked", IDS);
		const after = await plusUntilMs(userId);
		expect(Math.abs(before - after - 10 * DAY)).toBeLessThan(SLACK);
		const row = await PlusSubscriptionModel.findOne({
			polarSubscriptionId: sub.id,
		}).lean();
		expect(row?.status).toBe("revoked");
		expect(row?.revokedAt).toBeInstanceOf(Date);

		await handleSubscription(sub, "revoked", IDS);
		await Promise.all([
			handleSubscription(sub, "revoked", IDS),
			handleSubscription(sub, "revoked", IDS),
		]);
		expect(await plusUntilMs(userId)).toBe(after);
	});

	test("active/canceled after a revocation keep revokedAt and grant no time back", async () => {
		const userId = await plusUser(30);
		const sub = subscription(userId);
		await paymentFor(sub, userId);
		await handleSubscription(sub, "revoked", IDS);
		const revoked = await PlusSubscriptionModel.findOne({
			polarSubscriptionId: sub.id,
		}).lean();
		const after = await plusUntilMs(userId);
		await handleSubscription(sub, "canceled", IDS);
		await handleSubscription(sub, "active", IDS);
		const row = await PlusSubscriptionModel.findOne({
			polarSubscriptionId: sub.id,
		}).lean();
		expect(row?.revokedAt?.getTime()).toBe(revoked?.revokedAt?.getTime());
		expect(row?.status).toBe("revoked");
		expect(await plusUntilMs(userId)).toBe(after);
		// A redelivered revocation after that still takes nothing more.
		await handleSubscription(sub, "revoked", IDS);
		expect(await plusUntilMs(userId)).toBe(after);
	});

	test("a late, older event does not undo a newer one", async () => {
		const userId = await plusUser(30);
		const sub = subscription(userId);
		const t0 = new Date(Date.now() - 2 * DAY);
		const t1 = new Date(Date.now() - DAY);
		await handleSubscription(
			at(sub, t1, { cancelAtPeriodEnd: true }),
			"canceled",
			IDS
		);
		await handleSubscription(at(sub, t0), "active", IDS);
		const row = await rowOf(sub.id);
		expect(row?.cancelAtPeriodEnd).toBe(true);
		expect(row?.polarModifiedAt?.getTime()).toBe(t1.getTime());
		// A newer event (the player resumed the subscription) applies.
		await handleSubscription(at(sub, new Date()), "active", IDS);
		expect((await rowOf(sub.id))?.cancelAtPeriodEnd).toBe(false);
	});

	test("10 events at once around a revocation: revoked for good, time taken once", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const sub = subscription(userId);
		await paymentFor(sub, userId);
		const events: SubscriptionEvent[] = [
			"active",
			"canceled",
			"revoked",
			"active",
			"revoked",
			"canceled",
			"active",
			"revoked",
			"active",
			"canceled",
		];
		await Promise.allSettled(
			events.map((event) => handleSubscription(sub, event, IDS))
		);
		// Polar redelivers whatever failed (a lost race on the first insert).
		for (const event of events) {
			// biome-ignore lint/performance/noAwaitInLoops: redeliveries one by one, like Polar
			await handleSubscription(sub, event, IDS);
		}
		expect((await rowOf(sub.id))?.status).toBe("revoked");
		const after = await plusUntilMs(userId);
		expect(Math.abs(before - after - 10 * DAY)).toBeLessThan(SLACK);
	});

	test("a period that already ended shortens nothing", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		await handleSubscription(
			subscription(userId, { currentPeriodEnd: new Date(Date.now() - DAY) }),
			"revoked",
			IDS
		);
		expect(await plusUntilMs(userId)).toBe(before);
	});

	test("a failed renewal takes nothing: nobody paid for the new period", async () => {
		const userId = await plusUser(40);
		const before = await plusUntilMs(userId);
		// Polar moved the period on, the card failed, and it gave up.
		const sub = subscription(userId, {
			currentPeriodEnd: new Date(Date.now() + 28 * DAY),
			currentPeriodStart: new Date(Date.now() - 3 * DAY),
		});
		await paymentFor(sub, userId, new Date(Date.now() - 34 * DAY));
		await handleSubscription(
			{ ...sub, status: "past_due" } as PolarSubscription,
			"updated",
			IDS
		);
		expect((await rowOf(sub.id))?.status).toBe("past_due");
		await handleSubscription(sub, "revoked", IDS);
		expect(await plusUntilMs(userId)).toBe(before);
		expect((await rowOf(sub.id))?.takenMs).toBe(0);
	});

	test("a refund and a revocation of one payment take its time once, in any order", async () => {
		for (const first of ["refund", "revoke"]) {
			// 60 days of other Titan+ (keys, coupons) that must stay.
			// biome-ignore lint/performance/noAwaitInLoops: two independent runs, one by one
			const userId = await plusUser(60);
			const before = await plusUntilMs(userId);
			const sub = subscription(userId, {
				currentPeriodEnd: new Date(Date.now() + 31 * DAY),
				currentPeriodStart: new Date(),
			});
			const order = polarOrder(userId, {
				billingReason: "subscription_cycle",
				netAmount: 199, // 239 with the tax in it
				productId: IDS.titanPlus,
				subscriptionId: sub.id,
				taxAmount: 40,
				totalAmount: 239,
			});
			await handleOrderPaid(order, IDS);
			expect(await plusUntilMs(userId)).toBe(before + PLUS_MONTH_MS);
			const refund = () =>
				handleOrderRefunded({
					...order,
					refundedAmount: 199,
					refundedTaxAmount: 40,
				});
			const revoke = () => handleSubscription(sub, "revoked", IDS);
			await (first === "refund" ? refund() : revoke());
			await (first === "refund" ? revoke() : refund());
			expect(Math.abs((await plusUntilMs(userId)) - before)).toBeLessThan(
				SLACK
			);
			expect((await rowOf(sub.id))?.takenMs).toBe(0);
		}
	});

	test("updated moves the renewal date and brings a resumed plan back", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const sub = subscription(userId);
		await handleSubscription(
			at(sub, new Date(Date.now() - DAY), { cancelAtPeriodEnd: true }),
			"canceled",
			IDS
		);
		const next = new Date(Date.now() + 41 * DAY);
		await handleSubscription(
			at(sub, new Date(), { currentPeriodEnd: next }),
			"updated",
			IDS
		);
		const row = await rowOf(sub.id);
		expect(row?.cancelAtPeriodEnd).toBe(false);
		expect(row?.currentPeriodEnd?.getTime()).toBe(next.getTime());
		expect(await plusUntilMs(userId)).toBe(before);
	});

	test("the first events of a new subscription can arrive together", async () => {
		const userId = await plusUser(30);
		const sub = subscription(userId);
		await Promise.all([
			handleSubscription(sub, "active", IDS),
			handleSubscription(sub, "updated", IDS),
			handleSubscription(sub, "updated", IDS),
		]);
		expect((await rowOf(sub.id))?.status).toBe("active");
	});

	test("never shortens below now", async () => {
		const userId = await plusUser(2);
		const sub = subscription(userId);
		await paymentFor(sub, userId);
		await handleSubscription(sub, "revoked", IDS);
		const after = await plusUntilMs(userId);
		expect(after).toBeLessThanOrEqual(Date.now());
		expect(after).toBeGreaterThan(Date.now() - SLACK);
	});

	test("another product or no user id is a no-op", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const other = subscription(userId, { productId: IDS.giftcard });
		await handleSubscription(other, "revoked", IDS);
		const anonymous = subscription(null);
		await handleSubscription(anonymous, "revoked", IDS);
		const invalid = subscription(null, {
			customer: { externalId: "not-an-object-id" },
		});
		await handleSubscription(invalid, "revoked", IDS);
		expect(await plusUntilMs(userId)).toBe(before);
		expect(
			await PlusSubscriptionModel.countDocuments({
				polarSubscriptionId: { $in: [other.id, anonymous.id, invalid.id] },
			})
		).toBe(0);
	});
});
