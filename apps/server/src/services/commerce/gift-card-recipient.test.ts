// A gift card for a friend: a ban, a trade ban or a block stops the checkout, and
// one that came after the checkout leaves the paid code with the buyer. A refund
// tells the friend what happened to their card.
import { describe, expect, test } from "bun:test";
import {
	BlockModel,
	CheckoutIntentModel,
	CouponModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	TradeBanModel,
} from "@hype/db";

import { billingHistory } from "./billing";
import { type PolarCheckoutParams, startCheckout } from "./checkout";
import { redeemCoupon } from "./coupons";
import { handleOrderPaid } from "./polar";
import { handleOrderRefunded } from "./polar-refund";
import { makeUser, polarOrder, profileOf, setupTestDb } from "./test-helpers";
import { giveTestTradeBan } from "./testing/trade-standing";

setupTestDb("gift_card_recipient");

const IDS = { giftcard: "prod_gc" };

const tradeBan = async (userId: mongoose.Types.ObjectId) =>
	giveTestTradeBan(userId, (await profileOf(userId))?.steamId ?? "");

/** Fake Polar: records the params and returns a fresh checkout id. */
function fakePolar() {
	const calls: PolarCheckoutParams[] = [];
	const create = (params: PolarCheckoutParams) => {
		calls.push(params);
		const id = `co_${new mongoose.Types.ObjectId().toHexString()}`;
		return Promise.resolve({ id, url: `https://polar.test/${id}` });
	};
	return { calls, create };
}

describe("gift card for a friend", () => {
	test("refused while a ban or a block is in the way", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		const polar = fakePolar();
		const start = () =>
			startCheckout(
				{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
				IDS,
				polar.create
			);
		await tradeBan(friend);
		await expect(start()).rejects.toMatchObject({ code: "PARTNER_BANNED" });
		await TradeBanModel.deleteMany({ userId: friend });
		await tradeBan(u);
		await expect(start()).rejects.toMatchObject({ code: "TRADE_BANNED" });
		await TradeBanModel.deleteMany({ userId: u });
		await BlockModel.create({ blockedId: u, blockerId: friend });
		await expect(start()).rejects.toMatchObject({ code: "BLOCKED" });
		await BlockModel.deleteMany({ blockerId: friend });
		expect(polar.calls).toHaveLength(0);
		await start();
		expect(polar.calls).toHaveLength(1);
	});

	test("a ban between the checkout and the payment leaves the code with the buyer", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			fakePolar().create
		);
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		await tradeBan(friend);
		await handleOrderPaid(
			polarOrder(u, {
				checkoutId: intent?.polarCheckoutId,
				product: { metadata: { credits: 1000 }, name: "Gift card" },
				productId: "prod_gc",
			}),
			IDS
		);
		const issued = (recipientId: typeof u) =>
			NotificationModel.countDocuments({
				recipientId,
				type: "giftcard.issued",
			});
		expect(await issued(friend)).toBe(0);
		expect(await issued(u)).toBe(1);
		expect(await CouponModel.countDocuments({ purchasedById: u })).toBe(1);
	});

	test("an account deleted between the checkout and the payment leaves the code with the buyer", async () => {
		const u = await makeUser();
		const friend = await makeUser();
		await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			fakePolar().create
		);
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		await ProfileModel.deleteOne({ userId: friend });
		await handleOrderPaid(
			polarOrder(u, {
				checkoutId: intent?.polarCheckoutId,
				product: { metadata: { credits: 1000 }, name: "Gift card" },
				productId: "prod_gc",
			}),
			IDS
		);
		const notes = await NotificationModel.find({
			recipientId: { $in: [u, friend] },
			type: "giftcard.issued",
		}).lean();
		expect(notes.map((note) => String(note.recipientId))).toEqual([String(u)]);
	});
});

describe("a refunded gift card (#4434)", () => {
	/** A paid card `u` sent to `friend`, with its code. */
	async function sentCard() {
		const u = await makeUser();
		const friend = await makeUser();
		await startCheckout(
			{ recipientId: String(friend), slug: "giftcard", userId: String(u) },
			IDS,
			fakePolar().create
		);
		const intent = await CheckoutIntentModel.findOne({ userId: u }).lean();
		const order = polarOrder(u, {
			checkoutId: intent?.polarCheckoutId,
			product: { metadata: { credits: 10 }, name: "Gift card" },
			productId: "prod_gc",
		});
		await handleOrderPaid(order, IDS);
		const coupon = await CouponModel.findOne({ purchasedById: u }).lean();
		return { code: coupon?.code ?? "", friend, order, u };
	}

	const toldOf = async (...users: mongoose.Types.ObjectId[]) => {
		const notes = await NotificationModel.find({
			recipientId: { $in: users },
			type: "giftcard.refunded",
		}).lean();
		return notes.map((n) => [String(n.recipientId), n.message]);
	};

	test("an unused code: the friend learns that it stopped working", async () => {
		const { friend, order, u } = await sentCard();
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await toldOf(u, friend)).toEqual([
			[
				String(friend),
				"The payment for the gift card you were sent was refunded, so its code no longer works.",
			],
		]);
	});

	test("a used code: the player who redeemed it learns what was taken back", async () => {
		const { code, friend, order, u } = await sentCard();
		await redeemCoupon(friend, code);
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await toldOf(u, friend)).toEqual([
			[
				String(friend),
				"The payment for a gift card you redeemed was refunded, so its $10.00 credits were taken back.",
			],
		]);
	});

	test("the buyer's Billing calls the card refunded, and an unused one unused", async () => {
		const { order, u } = await sentCard();
		const card = async () => (await billingHistory(u)).giftcards[0];
		expect(await card()).toMatchObject({ redeemed: false, refunded: false });
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await card()).toMatchObject({ refunded: true });
	});

	test("a buyer who used the code is not told of their own refund", async () => {
		const { code, order, u } = await sentCard();
		await redeemCoupon(u, code);
		await handleOrderRefunded({ ...order, refundedAmount: 500 });
		expect(await toldOf(u)).toEqual([]);
	});
});
