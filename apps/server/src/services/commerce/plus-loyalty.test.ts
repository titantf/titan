// Titan+ loyalty months: the rule (`loyaltyMonths`) on its own, and on the
// records a real player has (`plusLoyalty`): gaps, imported rows, the trial,
// refunds, active, cancelled and revoked subscriptions, lifetime.
import { describe, expect, test } from "bun:test";

import {
	AdventClaimModel,
	ChallengeSetModel,
	ChallengeUserStateModel,
	CouponClaimModel,
	CouponModel,
	DonationModel,
	ItemHistoryModel,
	LedgerEntryModel,
	mongoose,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PLUS_TRIAL_MS,
	PlusSubscriptionModel,
	PromotionClaimModel,
	RoleGrantModel,
} from "@hype/db";

import { PROMOTION_FREE_TRIAL } from "./constants";
import { extendPlus, shortenPlus } from "./plus";
import {
	LEGACY_UNDATED_BEFORE,
	loyaltyMonths,
	plusLoyalty,
} from "./plus-loyalty";
import {
	makeItem,
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
} from "./test-helpers";

setupTestDb("plus-loyalty");

const M = PLUS_MONTH_MS;
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 13, 12);
const ago = (ms: number) => new Date(NOW - ms);
/** Months of a lifetime member counted from 22 Jan 2019. */
const SINCE_2019 = Math.floor((NOW - LEGACY_UNDATED_BEFORE.getTime()) / M);

const rec = (fields: Partial<Parameters<typeof loyaltyMonths>[0]>) => ({
	firstAt: null,
	grantedMs: 0,
	perkUntil: null,
	plusUntil: null,
	removedMs: 0,
	...fields,
});

describe("loyaltyMonths (the rule)", () => {
	test("nothing on record is zero", () => {
		expect(loyaltyMonths(rec({}), NOW)).toBe(0);
	});

	test("used time counts in whole 31-day months, prepaid time does not", () => {
		// 3 months bought, 1 month and a day ago: 1 month used, 2 still to come.
		const plusUntil = new Date(NOW + 2 * M - DAY);
		expect(loyaltyMonths(rec({ grantedMs: 3 * M, plusUntil }), NOW)).toBe(1);
		// A day short of the first month: no month yet.
		expect(
			loyaltyMonths(rec({ grantedMs: M, plusUntil: new Date(NOW + DAY) }), NOW)
		).toBe(0);
	});

	test("a lapse pauses, it never resets", () => {
		// 2 months, then a year off, then 1 more: all three ended in the past.
		const ended = ago(100 * DAY);
		expect(
			loyaltyMonths(rec({ grantedMs: 3 * M, plusUntil: ended }), NOW)
		).toBe(3);
	});

	test("revoked time is taken back", () => {
		expect(
			loyaltyMonths(
				rec({ grantedMs: 2 * M, plusUntil: ago(DAY), removedMs: M / 2 }),
				NOW
			)
		).toBe(1);
	});

	test("lifetime counts from the first dated record", () => {
		expect(
			loyaltyMonths(
				rec({
					firstAt: NOW - 25 * M,
					grantedMs: 3 * M,
					plusUntil: PLUS_LIFETIME,
				}),
				NOW
			)
		).toBe(25);
		// Undated: what was granted.
		expect(
			loyaltyMonths(rec({ grantedMs: 3 * M, plusUntil: PLUS_LIFETIME }), NOW)
		).toBe(3);
		// No dated record: from the start the records give (#879).
		const life = { lifetimeStartAt: NOW - 30 * M, plusUntil: PLUS_LIFETIME };
		expect(loyaltyMonths(rec(life), NOW)).toBe(30);
		// A dated record wins over that start, the granted time if it is more.
		expect(loyaltyMonths(rec({ ...life, firstAt: NOW - 5 * M }), NOW)).toBe(5);
		expect(loyaltyMonths(rec({ ...life, grantedMs: 40 * M }), NOW)).toBe(40);
	});

	test("a staff perk is not counted, own time past it is prepaid", () => {
		const perkUntil = NOW + 10 * M;
		// 4 own months stacked past a timed role: all still to come.
		expect(
			loyaltyMonths(
				rec({
					grantedMs: 4 * M,
					perkUntil,
					plusUntil: new Date(perkUntil + 4 * M),
				}),
				NOW
			)
		).toBe(0);
		// A permanent role: own time is all treated as used.
		expect(
			loyaltyMonths(
				rec({
					grantedMs: 4 * M,
					perkUntil: PLUS_LIFETIME.getTime(),
					plusUntil: PLUS_LIFETIME,
				}),
				NOW
			)
		).toBe(4);
		// Staff with no own time get no months for the perk.
		expect(
			loyaltyMonths(rec({ perkUntil, plusUntil: new Date(perkUntil) }), NOW)
		).toBe(0);
	});
});

/** A Titan+ payment at `at`: the Donation row and the time on the profile, as the grant paths write them. */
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

const monthsOf = async (userId: Oid) => {
	const p = await profileOf(userId);
	return (await plusLoyalty(userId, p?.plusUntil ?? null, new Date(NOW)))
		.months;
};

describe("plusLoyalty (records)", () => {
	test("stretches with a gap add up", async () => {
		const u = await makeUser();
		await pay(u, 2, ago(20 * M));
		await pay(u, 1, ago(6 * M)); // after a lapse of a year
		expect(await monthsOf(u)).toBe(3);
	});

	test("active: only the months already used count", async () => {
		const u = await makeUser();
		await pay(u, 12, ago(4 * M + DAY));
		expect(await monthsOf(u)).toBe(4);
	});

	test("imported rows (undated) count their months; amount-only rows add nothing", async () => {
		const u = await makeUser();
		await DonationModel.collection.insertOne({
			amountCents: 1000,
			currency: "SGD",
			date: null,
			months: 5,
			type: "plus",
			userId: u,
		});
		await DonationModel.collection.insertOne({
			amountCents: 2000,
			currency: "SGD",
			date: null,
			type: "plus",
			userId: u,
		});
		expect(await monthsOf(u)).toBe(5);
	});

	test("a used Titan+ pass counts as one month, another used gift does not", async () => {
		const u = await makeUser();
		const pass = await makeItem({ function: "Item_GiftPlus" });
		const card = await makeItem({ function: "Item_Gift5" });
		const used = (itemId: string, at: Date, serial: number) =>
			ItemHistoryModel.create({
				at,
				event: "used",
				fromUserId: u,
				itemId,
				location: "gone",
				seq: 1,
				serial,
				userIds: [u],
				via: "applied",
			});
		await pay(u, 2, ago(10 * M));
		await used(card, ago(5 * M), 900_000_001);
		expect(await monthsOf(u)).toBe(2);
		// A pass that ran out: one month more.
		await extendPlus(u, M, null, ago(5 * M));
		await used(pass, ago(5 * M), 900_000_002);
		expect(await monthsOf(u)).toBe(3);
		// One that still runs takes nothing off the months before it.
		await extendPlus(u, M, null, ago(10 * DAY));
		await used(pass, ago(10 * DAY), 900_000_003);
		expect(await monthsOf(u)).toBe(3);
	});

	test("the free trial does not count, and is used up first", async () => {
		const u = await makeUser();
		await extendPlus(u, PLUS_TRIAL_MS, null, ago(3 * M));
		await PromotionClaimModel.create({
			date: ago(3 * M),
			promotionId: PROMOTION_FREE_TRIAL,
			userId: u,
		});
		await pay(u, 2, ago(3 * M));
		// 2 months + 7 days ran out a while ago: the 2 paid months count.
		expect(await monthsOf(u)).toBe(2);
	});

	test("a refunded payment (Donation removed) does not count", async () => {
		const u = await makeUser();
		await pay(u, 2, ago(10 * M));
		await pay(u, 3, ago(2 * M));
		// Refund of the second one: its Donation goes, its time is taken back.
		await DonationModel.deleteOne({ months: 3, userId: u });
		await shortenPlus(u, 3 * M, null, new Date(NOW));
		expect(await monthsOf(u)).toBe(2);
	});

	test("cancelled at period end still counts as it is used; revoked takes the rest back", async () => {
		const cancelled = await makeUser();
		// Monthly renewals; the third period started 10 days ago and is the last.
		await pay(cancelled, 1, ago(10 * DAY + 2 * M));
		await pay(cancelled, 1, ago(10 * DAY + M));
		await pay(cancelled, 1, ago(10 * DAY));
		await PlusSubscriptionModel.create({
			cancelAtPeriodEnd: true,
			currentPeriodEnd: new Date(NOW + M - 10 * DAY),
			polarSubscriptionId: `sub_c_${String(cancelled)}`,
			userId: cancelled,
		});
		// 2 months and 10 days used, the rest of the period still to come.
		expect(await monthsOf(cancelled)).toBe(2);

		const revoked = await makeUser();
		const periodEnd = new Date(NOW + M - 10 * DAY);
		await pay(revoked, 1, ago(10 * DAY + M));
		await pay(revoked, 1, ago(10 * DAY));
		// Revoked 10 days into the second period: the webhook removes the rest.
		await PlusSubscriptionModel.create({
			currentPeriodEnd: periodEnd,
			polarSubscriptionId: `sub_r_${String(revoked)}`,
			revokedAt: new Date(NOW),
			status: "revoked",
			userId: revoked,
		});
		await shortenPlus(revoked, periodEnd.getTime() - NOW, null, new Date(NOW));
		// 1 month and 10 days used.
		expect(await monthsOf(revoked)).toBe(1);
	});

	test("coupons, advent doors, ticket redemptions and challenge packs count", async () => {
		const u = await makeUser();
		const coupon = await CouponModel.create({
			code: `PLUS-${String(u)}`,
			rewardAmount: 2,
			rewardType: "plus",
		});
		await CouponClaimModel.create({
			claimedAt: ago(30 * M),
			couponId: coupon._id,
			userId: u,
		});
		await AdventClaimModel.create({
			day: 25,
			kind: "door",
			openedAt: ago(12 * M),
			paid: [
				{ amount: 1, kind: "plus" },
				{ amount: 50, kind: "gems" },
			],
			steamId: "1",
			userId: u,
			utcDay: "2025-12-25",
			year: 2025,
		});
		await LedgerEntryModel.create({
			balanceAfter: 0,
			createdAt: ago(8 * M),
			currency: "tickets",
			delta: -100,
			meta: { days: 31 },
			reason: "redeem.plus",
			userId: u,
		});
		const set = await ChallengeSetModel.create({
			categoryId: new mongoose.Types.ObjectId(),
			name: "Loyalty test pack",
			plusMonths: 1,
		});
		await ChallengeUserStateModel.create({ plusSetIds: [set._id], userId: u });
		// All of it ran out before now.
		await extendPlus(u, 5 * M, null, ago(7 * M));
		expect(await monthsOf(u)).toBe(5);
	});

	test("lifetime counts from the first dated payment", async () => {
		const u = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		await DonationModel.create({
			amountCents: 5000,
			date: ago(40 * M + DAY),
			months: 3,
			userId: u,
		});
		expect(await monthsOf(u)).toBe(40);
	});

	test("lifetime with an undated payment counts from 22 Jan 2019 (#879)", async () => {
		const u = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		await DonationModel.collection.insertOne({
			amountCents: 990,
			currency: "SGD",
			date: null,
			legacyId: 7,
			months: 3,
			type: "plus",
			userId: u,
		});
		expect(await monthsOf(u)).toBe(SINCE_2019);
	});

	test("lifetime with no record counts from the role: this site's date, else 22 Jan 2019 (#879)", async () => {
		const onSite = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		await RoleGrantModel.collection.insertOne({
			createdAt: ago(30 * M + DAY),
			flags: "rt",
			steamId: String(onSite),
			userId: onSite,
		});
		expect(await monthsOf(onSite)).toBe(30);

		// An imported role: its createdAt is the import, not when it was given.
		const imported = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		await RoleGrantModel.collection.insertOne({
			createdAt: ago(DAY),
			flags: "rt",
			legacyId: 9001,
			steamId: String(imported),
			userId: imported,
		});
		expect(await monthsOf(imported)).toBe(SINCE_2019);
		// No role row at all: the same.
		const none = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		expect(await monthsOf(none)).toBe(SINCE_2019);
	});
});
