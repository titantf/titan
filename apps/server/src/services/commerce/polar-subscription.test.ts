// Polar subscription webhooks → PlusSubscription state; a revocation takes
// back the unused part of the period exactly once (redeliveries and later
// active/canceled events grant nothing back).
import { describe, expect, test } from "bun:test";

import type { PolarSubscription } from "@hype/auth/lib/polar-hooks";
import { mongoose, PlusSubscriptionModel } from "@hype/db";

import { handleSubscription } from "./polar";
import type { Oid } from "./test-helpers";
import { makeUser, profileOf, setupTestDb } from "./test-helpers";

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
		cancel_at_period_end: false,
		current_period_end: new Date(Date.now() + 10 * DAY).toISOString(),
		customer: { external_id: userId ? String(userId) : null },
		id: `sub_${new mongoose.Types.ObjectId().toHexString()}`,
		product_id: IDS.titanPlus,
		status: "active",
		...fields,
	} as unknown as PolarSubscription;
}

/** A user whose Titan+ runs `days` from now. */
const plusUser = (days: number) =>
	makeUser({}, { plusUntil: new Date(Date.now() + days * DAY) });

const plusUntilMs = async (userId: Oid) =>
	(await profileOf(userId))?.plusUntil?.getTime() ?? 0;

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
		expect(await plusUntilMs(userId)).toBe(after);
		// A redelivered revocation after that still takes nothing more.
		await handleSubscription(sub, "revoked", IDS);
		expect(await plusUntilMs(userId)).toBe(after);
	});

	test("a period that already ended shortens nothing", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		await handleSubscription(
			subscription(userId, {
				current_period_end: new Date(Date.now() - DAY).toISOString(),
			}),
			"revoked",
			IDS
		);
		expect(await plusUntilMs(userId)).toBe(before);
	});

	test("never shortens below now", async () => {
		const userId = await plusUser(2);
		await handleSubscription(subscription(userId), "revoked", IDS);
		const after = await plusUntilMs(userId);
		expect(after).toBeLessThanOrEqual(Date.now());
		expect(after).toBeGreaterThan(Date.now() - SLACK);
	});

	test("another product or no user id is a no-op", async () => {
		const userId = await plusUser(30);
		const before = await plusUntilMs(userId);
		const other = subscription(userId, { product_id: IDS.giftcard });
		await handleSubscription(other, "revoked", IDS);
		const anonymous = subscription(null);
		await handleSubscription(anonymous, "revoked", IDS);
		const invalid = subscription(null, {
			customer: { external_id: "not-an-object-id" },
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
