// The loyalty crest after staff end Titan+ early (#6163): only the months that
// were really used count, also after a refund of the same payment.
import { describe, expect, test } from "bun:test";

import {
	DonationModel,
	mongoose,
	PaymentOrderModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PLUS_TRIAL_MS,
	ProfileModel,
	RoleGrantModel,
} from "@hype/db";

import { extendPlus } from "./plus";
import { lifetimeEnd, timedEnd } from "./plus-ends";
import { plusLoyalty } from "./plus-loyalty";
import { handleOrderRefunded } from "./polar-refund";
import { endPlus } from "./subscriber-end";
import {
	makeUser,
	type Oid,
	polarOrder,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("plus-ends");

const { ObjectId } = mongoose.Types;
const M = PLUS_MONTH_MS;
const DAY = 86_400_000;
const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms);
const staff = { id: new ObjectId(), name: "Staff" };

/** Months of Titan+ given at `at`, as the grant paths write them. */
async function pay(userId: Oid, months: number, at: Date, extra = {}) {
	await extendPlus(userId, months * M, null, at);
	await DonationModel.create({
		amountCents: 500 * months,
		currency: "USD",
		date: at,
		months,
		type: "plus",
		userId,
		...extra,
	});
}

/** The same through Polar; returns the order to refund. */
async function payPolar(userId: Oid, months: number, at: Date) {
	const order = polarOrder(userId);
	const payment = await PaymentOrderModel.create({
		amountCents: order.totalAmount,
		createdAt: at,
		currency: "usd",
		fulfilment: { grantedMs: months * M },
		polarCustomerId: "cus_test",
		polarOrderId: order.id,
		polarProductId: "prod_plus",
		productName: "Titan+",
		slug: "titan-plus",
		status: "fulfilled",
		userId,
	});
	await pay(userId, months, at, { paymentOrderId: payment._id });
	return { ...order, refundedAmount: order.totalAmount };
}

/** Titan+ for life from staff at `at` (./subscriber-grant). */
async function giveLifetime(userId: Oid, at: Date) {
	await ProfileModel.updateOne(
		{ userId },
		{ $set: { plusUntil: PLUS_LIFETIME } }
	);
	await DonationModel.create({
		amountCents: 0,
		currency: "USD",
		date: at,
		grantedById: staff.id,
		months: 0,
		type: "plus",
		userId,
	});
}

const end = (userId: Oid, { at = new Date(NOW), lifetime = false } = {}) =>
	endPlus(
		{ actor: staff, lifetime, reason: "test", userId: String(userId) },
		at
	);

const monthsOf = async (userId: Oid, at = NOW) => {
	const p = await profileOf(userId);
	return (await plusLoyalty(userId, p?.plusUntil ?? null, new Date(at))).months;
};

const endsOf = async (userId: Oid) => (await profileOf(userId))?.plusEnds;

describe("timed Titan+ ended by staff", () => {
	test("12 months ended after one count as one", async () => {
		const u = await makeUser();
		await pay(u, 12, ago(M + DAY));
		expect(await monthsOf(u)).toBe(1);
		await end(u);
		expect(await monthsOf(u)).toBe(1);
		// Months bought afterwards count again as they are used.
		await pay(u, 2, new Date(NOW));
		expect(await monthsOf(u)).toBe(1);
		expect(await monthsOf(u, NOW + 3 * M)).toBe(3);
	});

	test("a second end is refused and changes nothing", async () => {
		const u = await makeUser();
		await pay(u, 12, ago(M + DAY));
		await end(u);
		const before = await endsOf(u);
		expect(before).toHaveLength(1);
		await expect(end(u)).rejects.toMatchObject({ code: "PLUS_NOT_ACTIVE" });
		expect(await endsOf(u)).toEqual(before);
		expect(await monthsOf(u)).toBe(1);
	});

	test("an ended free trial takes nothing off months bought later", async () => {
		const u = await makeUser();
		await extendPlus(u, PLUS_TRIAL_MS, null, ago(DAY));
		await end(u);
		await pay(u, 1, new Date(NOW));
		expect(await monthsOf(u, NOW + 2 * M)).toBe(1);
	});

	test("ended before the taken time was stored: counts as it did", async () => {
		const u = await makeUser();
		await pay(u, 12, ago(M + DAY));
		await ProfileModel.updateOne(
			{ userId: u },
			{ $set: { plusUntil: new Date(NOW) } }
		);
		expect(await endsOf(u)).toBeUndefined();
		expect(await monthsOf(u)).toBe(12);
	});
});

describe("lifetime Titan+ ended by staff", () => {
	test("the months used under it stay counted", async () => {
		const u = await makeUser();
		await giveLifetime(u, ago(5 * M + DAY));
		expect(await monthsOf(u)).toBe(5);
		await end(u, { lifetime: true });
		expect(await monthsOf(u)).toBe(5);
		expect(await monthsOf(u, NOW + 10 * M)).toBe(5);
		// Lifetime once more: goes on from there.
		await giveLifetime(u, new Date(NOW + 10 * M));
		expect(await monthsOf(u, NOW + 12 * M)).toBe(7);
	});

	test("own months from before it count as far as they were used", async () => {
		const u = await makeUser();
		// One of 12 months used, then 5 months of lifetime.
		await pay(u, 12, ago(6 * M + 2 * DAY));
		await giveLifetime(u, ago(5 * M + DAY));
		await end(u, { lifetime: true });
		expect(await monthsOf(u)).toBe(6);
		await expect(end(u, { lifetime: true })).rejects.toMatchObject({
			code: "PLUS_NOT_ACTIVE",
		});
		expect(await endsOf(u)).toHaveLength(1);
	});

	test("a lifetime role counts from the day it was given", async () => {
		const u = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		const steamId = (await profileOf(u))?.steamId ?? "";
		await RoleGrantModel.collection.insertOne({
			createdAt: ago(3 * M + DAY),
			flags: "r",
			steamId,
			userId: u,
		});
		expect(await monthsOf(u)).toBe(3);
		await end(u, { lifetime: true });
		// The end deletes the role; its months stay.
		expect(await RoleGrantModel.exists({ steamId })).toBeNull();
		expect(await monthsOf(u)).toBe(3);
	});
});

describe("refund after the end", () => {
	test("the time is not taken off twice, and later time is kept", async () => {
		const u = await makeUser();
		await pay(u, 2, ago(10 * M)); // used up long ago
		const order = await payPolar(u, 12, ago(DAY));
		await end(u);
		expect(await monthsOf(u)).toBe(2);
		await extendPlus(u, 3 * M, null, new Date(NOW));
		await handleOrderRefunded(order);
		// Only the day that was used comes off the time given since.
		const until = (await profileOf(u))?.plusUntil?.getTime();
		expect(until).toBe(NOW + 3 * M - DAY);
		expect((await endsOf(u))?.[0]?.takenMs).toBe(0);
		expect(await monthsOf(u, NOW + 4 * M)).toBe(2);
		// Told twice: nothing changes.
		await handleOrderRefunded(order);
		expect((await profileOf(u))?.plusUntil?.getTime()).toBe(until);
		expect((await endsOf(u))?.[0]?.takenMs).toBe(0);
	});

	test("a payment from after the end leaves the end alone", async () => {
		const u = await makeUser();
		await pay(u, 12, ago(3 * M));
		await end(u, { at: ago(2 * M - DAY) });
		const order = await payPolar(u, 6, ago(DAY));
		const before = await endsOf(u);
		await handleOrderRefunded(order);
		expect(await endsOf(u)).toEqual(before);
		expect(await monthsOf(u)).toBe(1);
	});
});

describe("what an end stores", () => {
	const at = new Date(NOW);
	const own = { firstAt: NOW - 8 * M, grantedMs: 12 * M, removedMs: 0 };

	test("timed: never more than the player's own time", () => {
		expect(timedEnd(own, 4 * M, at).takenMs).toBe(4 * M);
		expect(timedEnd({ ...own, grantedMs: M }, 4 * M, at).takenMs).toBe(M);
	});

	test("lifetime with no start on record: only own time that has passed", () => {
		expect(lifetimeEnd(own, null, at)).toEqual({
			at,
			lifetimeMs: 0,
			takenMs: 4 * M,
		});
	});
});
