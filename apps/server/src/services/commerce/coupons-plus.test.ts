// Promo codes, coupon rewards, Titan+ trial and staff grants.
import { describe, expect, test } from "bun:test";

import {
	CouponClaimModel,
	CouponModel,
	DonationModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	PLUS_TRIAL_MS,
	ProfileModel,
	PromotionClaimModel,
	ServerCostMonthModel,
	ServerLogModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { getServerCosts } from "../servers/costs";
import {
	applyCouponReward,
	createCoupon,
	parseCouponReward,
	redeemCoupon,
	redeemHistory,
	rewardText,
} from "./coupons";
import {
	claimFreeTrial,
	extendPlus,
	grantPlus,
	monthlyGoal,
	plusEndLine,
} from "./plus";
import {
	ledgerOf,
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { getProfileByUserId } from "./users";

setupTestDb("coupons");

const coupon = (code: string, fields: Record<string, unknown> = {}) =>
	createCoupon({
		code,
		comments: "",
		reward: { amount: 400, type: "gems" },
		uses: 0,
		validSeconds: 0,
		...fields,
	});

describe("coupon rewards", () => {
	test("parses legacy reward strings (credits in cents)", () => {
		expect(parseCouponReward("400 Gems")).toEqual({
			amount: 400,
			type: "gems",
		});
		expect(parseCouponReward("$1000")).toEqual({
			amount: 100_000,
			type: "credits",
		});
		expect(parseCouponReward("3 Month(s) Titan Plus")).toEqual({
			amount: 3,
			type: "plus",
		});
		expect(parseCouponReward("free stuff")).toBeNull();
	});

	test("credits with cents show both digits, and read back the same (#5977)", () => {
		const text = (amount: number) => rewardText({ amount, type: "credits" });
		expect([250, 10, 500, 100_000].map(text)).toEqual([
			"$2.50",
			"$0.10",
			"$5",
			"$1,000",
		]);
		expect(parseCouponReward(text(250))).toEqual({
			amount: 250,
			type: "credits",
		});
	});

	test("applyCouponReward credits gems/credits with the coupon as ledger ref and extends Plus", async () => {
		const u = await makeUser();
		const ref = { id: "c0ffee", type: "Coupon" };
		await withTransaction(async (session) => {
			await applyCouponReward(
				u,
				{ amount: 250, type: "credits" },
				ref,
				session
			);
			await applyCouponReward(u, { amount: 40, type: "gems" }, ref, session);
		});
		const before = Date.now();
		const { plusUntil } = await withTransaction((session) =>
			applyCouponReward(u, { amount: 1, type: "plus" }, ref, session)
		);
		const p = await profileOf(u);
		expect(p?.credits).toBe(250);
		expect(p?.gems).toBe(40);
		const rows = await ledgerOf(u, "coupon.redeem");
		expect(rows.map((r) => r.refId)).toEqual(["c0ffee", "c0ffee"]);
		expect(new Date(plusUntil ?? 0).getTime() - before).toBeGreaterThanOrEqual(
			PLUS_MONTH_MS - 5000
		);
		// Zero rewards are no-ops.
		expect(
			await withTransaction((session) =>
				applyCouponReward(u, { amount: 0, type: "gems" }, ref, session)
			)
		).toEqual({});
	});
});

describe("redeem", () => {
	test("concurrent redeems by one user grant once; uses limit is enforced", async () => {
		await coupon("ONCE", { uses: 1 });
		const u1 = await makeUser();
		const u2 = await makeUser();
		const { ok } = await race(6, () => redeemCoupon(u1, "ONCE"));
		expect(ok).toHaveLength(1);
		expect((await profileOf(u1))?.gems).toBe(400);
		await expect(redeemCoupon(u2, "ONCE")).rejects.toMatchObject({
			code: "NO_USES_LEFT",
		});
		expect((await profileOf(u2))?.gems).toBe(0);
	});

	test("many users race for the last uses: never over-granted", async () => {
		await coupon("THREE", { uses: 3 });
		const users = await Promise.all(
			Array.from({ length: 8 }, () => makeUser())
		);
		const { ok } = await race(8, (i) => redeemCoupon(users[i] as Oid, "THREE"));
		expect(ok).toHaveLength(3);
	});

	test("unknown, expired and Plus codes", async () => {
		const u = await makeUser();
		await expect(redeemCoupon(u, "NOPE")).rejects.toMatchObject({
			code: "INVALID_CODE",
		});
		await createCoupon(
			{
				code: "OLD",
				comments: "",
				reward: { amount: 1, type: "gems" },
				uses: 0,
				validSeconds: 1,
			},
			null,
			new Date(Date.now() - 10_000)
		);
		await expect(redeemCoupon(u, "OLD")).rejects.toMatchObject({
			code: "EXPIRED",
		});
		await coupon("PLUS2", { reward: { amount: 2, type: "plus" } });
		const before = Date.now();
		await redeemCoupon(u, "PLUS2");
		const until = (await profileOf(u))?.plusUntil?.getTime() ?? 0;
		expect(until - before).toBeGreaterThanOrEqual(2 * PLUS_MONTH_MS - 5000);
		expect(until - before).toBeLessThanOrEqual(2 * PLUS_MONTH_MS + 5000);
	});

	test("a Titan+ code is refused with lifetime Titan+, and is not used up", async () => {
		const made = await coupon("PLUSLIFE", {
			reward: { amount: 1, type: "plus" },
			uses: 1,
		});
		const u = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		await expect(redeemCoupon(u, "PLUSLIFE")).rejects.toMatchObject({
			code: "PLUS_LIFETIME",
			status: 409,
		});
		expect(await CouponClaimModel.countDocuments({ userId: u })).toBe(0);
		const kept = await CouponModel.findById(made?._id).lean();
		expect(kept?.usesRemaining).toBe(1);
		// Gems are worth the same to a lifetime member.
		await coupon("GEMSLIFE");
		await redeemCoupon(u, "GEMSLIFE");
		expect((await profileOf(u))?.gems).toBe(400);
		// The code still works for somebody it adds to.
		const friend = await makeUser();
		await redeemCoupon(friend, "PLUSLIFE");
		expect((await profileOf(friend))?.plusUntil).toBeInstanceOf(Date);
	});

	test("the history leaves out the note staff typed, and keeps the gift card line", async () => {
		const u = await makeUser();
		await coupon("NOTED", { comments: "For the winner of the event" });
		await coupon("CARD", { comments: "Gift card ($5)", kind: "giftcard" });
		await redeemCoupon(u, "NOTED");
		await redeemCoupon(u, "CARD");
		const rows = await redeemHistory(u);
		expect(rows.map(({ code, comments }) => [code, comments])).toEqual([
			["CARD", "Gift card ($5)"],
			["NOTED", ""],
		]);
	});
});

describe("titan plus", () => {
	test("a notice says when Titan+ ends, or that it never does", () => {
		expect(plusEndLine(new Date("2026-11-01T00:00:00.000Z"))).toBe(
			"Your Titan+ now ends on Sun, 1 Nov 2026, 00:00 UTC."
		);
		expect(plusEndLine(PLUS_LIFETIME)).toBe("Your Titan+ never ends.");
	});

	test("lifetime is never shortened or extended", async () => {
		const u = await makeUser();
		await ProfileModel.updateOne({ userId: u }, { plusUntil: PLUS_LIFETIME });
		const until = await extendPlus(u, PLUS_MONTH_MS);
		expect(until.getTime()).toBe(PLUS_LIFETIME.getTime());
	});

	test("free trial: group members only, once, even when raced", async () => {
		const u = await makeUser();
		await expect(
			claimFreeTrial(u, () => Promise.resolve(false))
		).rejects.toMatchObject({ code: "NOT_IN_GROUP" });
		const before = Date.now();
		const { ok } = await race(4, () =>
			claimFreeTrial(u, () => Promise.resolve(true))
		);
		expect(ok).toHaveLength(1);
		expect(await PromotionClaimModel.countDocuments({ userId: u })).toBe(1);
		const until = (await profileOf(u))?.plusUntil?.getTime() ?? 0;
		expect(until - before).toBeLessThanOrEqual(PLUS_TRIAL_MS + 5000);
		await expect(
			claimFreeTrial(u, () => Promise.resolve(true))
		).rejects.toMatchObject({ code: "ALREADY_CLAIMED" });
	});

	test("free trial: lifetime Titan+ is refused and keeps the trial (#4323)", async () => {
		const u = await makeUser({}, { plusUntil: PLUS_LIFETIME });
		const claim = () => claimFreeTrial(u, () => Promise.resolve(true));
		await expect(claim()).rejects.toMatchObject({ code: "PLUS_LIFETIME" });
		expect(await PromotionClaimModel.countDocuments({ userId: u })).toBe(0);
		// The lifetime ended (a staff role that was over): the trial is there.
		await ProfileModel.updateOne({ userId: u }, { plusUntil: new Date() });
		await claim();
		expect(await PromotionClaimModel.countDocuments({ userId: u })).toBe(1);
	});

	test("staff grant records the donation in cents", async () => {
		const u = await makeUser();
		const target = await getProfileByUserId(u);
		await grantPlus({
			amountCents: 229,
			currency: "USD",
			grantedBy: { id: u, name: "root" },
			months: 1,
			target,
		});
		const donation = await DonationModel.findOne({ userId: u }).lean();
		expect(donation?.amountCents).toBe(229);
		const staffLog = await ServerLogModel.findOne({ actorId: u }).lean();
		expect(staffLog?.message).toContain("granted 1 month(s) of Titan Plus");
	});

	test("a staff grant records the bonus month of the first one, for loyalty", async () => {
		const u = await makeUser();
		const grant = async (months: number) =>
			grantPlus({
				amountCents: 229,
				currency: "USD",
				grantedBy: { id: u, name: "root" },
				months,
				target: await getProfileByUserId(u),
			});
		expect((await grant(1)).bonusMonth).toBe(true);
		expect((await grant(3)).bonusMonth).toBe(false);
		const rows = await DonationModel.find({ userId: u }).lean();
		expect(rows.map((row) => row.months).sort()).toEqual([2, 3]);
	});

	test("Titan+ goal = the Azure month cost vs all money in USD (#954)", async () => {
		const u = await makeUser();
		// A future month, so donations recorded by other tests (dated now) are older.
		const now = new Date(Date.UTC(2099, 2, 15));
		await DonationModel.create([
			{
				amountCents: 5000,
				currency: "SGD",
				date: new Date(Date.UTC(2099, 2, 2)),
				userId: u,
			},
			{
				amountCents: 3000,
				currency: "USD",
				date: new Date(Date.UTC(2099, 2, 3)),
				userId: u,
			},
			// Last month: not counted.
			{
				amountCents: 9900,
				currency: "SGD",
				date: new Date(Date.UTC(2099, 1, 28)),
				userId: u,
			},
		]);
		// No cost read yet: no goal, nothing made up.
		expect(await monthlyGoal(now)).toBeNull();
		await ServerCostMonthModel.create({
			actualCents: 4200,
			fetchedAt: now,
			forecastCents: 10_000,
			month: "2099-03",
		});
		const costs = await getServerCosts(now);
		expect(costs).toMatchObject({
			available: true,
			currency: "USD",
			goalCents: 10_000,
			// No SGD rate stored for 2099: kept apart, not guessed.
			otherCurrencies: [{ amountCents: 5000, currency: "SGD" }],
			raisedCents: 3000,
		});
		expect(await monthlyGoal(now)).toEqual({
			currency: "USD",
			otherCurrencies: [{ amountCents: 5000, currency: "SGD" }],
			raisedCents: 3000,
			targetCents: 10_000,
		});
	});
});
