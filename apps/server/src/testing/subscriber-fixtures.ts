// One Titan Plus player of each kind, for the subscribers route tests:
// paid (renews), paid with keys, granted by staff, trial, coupon, lifetime
// (imported), ended, long gone, staff perk only, and staff with time of
// their own.
import { expect } from "bun:test";
import { randomUUID } from "node:crypto";
import type { Cast, TestUser } from "./staff-people-harness";
import {
	call,
	db,
	inDays,
	makeModerator,
	makeUser,
	setPlus,
	subscriber,
} from "./staff-people-harness";

export interface Subscribers {
	/** Titan Plus coupon (3 months) claimed 83 days ago; 10 days left. */
	coupon: TestUser;
	/** Ended 5 days ago; paid once, 36 days ago. */
	ended: TestUser;
	/** Granted by root through POST /api/commerce/admin/plus (2 months + bonus month). */
	granted: TestUser;
	/** Paid with TF2 keys; 40 days left; a subscription set to cancel. */
	keys: TestUser;
	/** Imported from the old site: lifetime, an `rt` grant, nothing on record. */
	lifetime: TestUser;
	/** Ended 60 days ago: outside the "ended" window. */
	longGone: TestUser;
	/** Paid by card twice (70 and 11 days ago); 20 days left; renews. */
	paid: TestUser;
	/** Permanent moderator: Titan Plus only through the role. */
	perk: TestUser;
	/** Permanent moderator who paid for one month 400 days ago: still the perk. */
	perkOldPayment: TestUser;
	/** Moderator until day 10 who was given Titan Plus until day 50. */
	staffSubscriber: TestUser;
	/** Free trial claimed 4 days ago; 3 days left. */
	trial: TestUser;
}

const { CouponClaimModel, CouponModel, DonationModel, PaymentOrderModel } = db;

const donation = (user: TestUser, daysAgo: number, extra: object = {}) => ({
	amountCents: 500,
	currency: "USD",
	date: inDays(-daysAgo),
	months: 1,
	steamId: user.steamId,
	userId: user.id,
	...extra,
});

async function paymentOrder(user: TestUser, polarOrderId: string) {
	const [order] = await PaymentOrderModel.create([
		{
			amountCents: 500,
			polarOrderId,
			slug: "titan-plus",
			status: "fulfilled",
			userId: user.id,
		},
	]);
	return order?._id;
}

const subscription = (user: TestUser, cancelAtPeriodEnd: boolean) =>
	db.PlusSubscriptionModel.create({
		cancelAtPeriodEnd,
		currentPeriodEnd: inDays(20),
		polarSubscriptionId: `sub-${randomUUID()}`,
		status: "active",
		userId: user.id,
	});

async function seedPaid(): Promise<TestUser> {
	const paid = await subscriber("Subscriber Paid", 20);
	await DonationModel.create([
		donation(paid, 70),
		donation(paid, 11, {
			paymentOrderId: await paymentOrder(paid, `polar-${randomUUID()}`),
		}),
	]);
	await subscription(paid, false);
	return paid;
}

async function seedKeys(): Promise<TestUser> {
	const keys = await subscriber("Subscriber Keys", 40);
	await DonationModel.create(
		donation(keys, 2, {
			paymentOrderId: await paymentOrder(keys, `tf2keys:${randomUUID()}`),
		})
	);
	// A subscription set to cancel does not renew.
	await subscription(keys, true);
	return keys;
}

async function seedGranted(root: TestUser): Promise<TestUser> {
	const granted = await makeUser("user", "Subscriber Granted");
	const res = await call("POST", "/api/commerce/admin/plus", {
		body: {
			amountCents: 0,
			currency: "SGD",
			months: 2,
			steamId: granted.steamId,
		},
		key: randomUUID(),
		user: root,
	});
	expect(res.status).toBe(200);
	return granted;
}

async function seedTrial(): Promise<TestUser> {
	const trial = await subscriber("Subscriber Trial", 3);
	await db.PromotionClaimModel.create({
		date: inDays(-4),
		promotionId: 2,
		steamId: trial.steamId,
		userId: trial.id,
	});
	return trial;
}

async function seedCoupon(): Promise<TestUser> {
	const coupon = await subscriber("Subscriber Coupon", 10);
	const code = `PLUS-${randomUUID()}`;
	const promo = await CouponModel.create({
		code,
		codeKey: code,
		rewardAmount: 3,
		rewardType: "plus",
	});
	await CouponClaimModel.create({
		claimedAt: inDays(-83),
		couponId: promo._id,
		steamId: coupon.steamId,
		userId: coupon.id,
	});
	return coupon;
}

async function seedLifetime(): Promise<TestUser> {
	const lifetime = await makeUser("user", "Subscriber Lifetime");
	await setPlus(lifetime, db.PLUS_LIFETIME);
	await db.RoleGrantModel.create({ flags: "rt", steamId: lifetime.steamId });
	return lifetime;
}

async function seedEnded(): Promise<TestUser> {
	const ended = await subscriber("Subscriber Ended", -5);
	await DonationModel.create(donation(ended, 36));
	return ended;
}

async function seedStaff(root: TestUser) {
	const perk = await makeUser("user", "Staff Perk Only");
	expect((await makeModerator(root, perk)).status).toBe(200);

	const perkOldPayment = await makeUser("user", "Staff Paid Long Ago");
	expect((await makeModerator(root, perkOldPayment)).status).toBe(200);
	await DonationModel.create(donation(perkOldPayment, 400));

	const staffSubscriber = await makeUser("user", "Staff Subscriber");
	expect((await makeModerator(root, staffSubscriber, inDays(10))).status).toBe(
		200
	);
	await setPlus(staffSubscriber, inDays(50));
	await DonationModel.create(
		donation(staffSubscriber, 1, { amountCents: 0, grantedById: root.id })
	);
	return { perk, perkOldPayment, staffSubscriber };
}

/** Creates every kind of Titan Plus player (sequentially: they share one database). */
export async function seedSubscribers({ root }: Cast): Promise<Subscribers> {
	const paid = await seedPaid();
	const keys = await seedKeys();
	const granted = await seedGranted(root);
	const trial = await seedTrial();
	const coupon = await seedCoupon();
	const lifetime = await seedLifetime();
	const ended = await seedEnded();
	const longGone = await subscriber("Subscriber Long Gone", -60);
	const staff = await seedStaff(root);
	return {
		coupon,
		ended,
		granted,
		keys,
		lifetime,
		longGone,
		paid,
		trial,
		...staff,
	};
}
