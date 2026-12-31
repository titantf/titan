// Withdrawals in review: which ones the bot may get again, what staff confirm
// before they close one by hand, and the switch that stops the bot at once.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BOT_PAYOUT_RETRY_REASONS } from "@hype/contracts/bot-exchange";
import {
	BanModel,
	ExchangeOrderModel,
	FeatureFlagModel,
	KeyPaymentModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	ServerLogModel,
	SteamBanCheckModel,
	StockModel,
} from "@hype/db";

import { withdrawGems } from "../commerce/exchange";
import { previewOrders, processOrders } from "../commerce/exchange-admin";
import { setSteamBanReader } from "../commerce/steam-bans";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { openWithdrawals } from "../commerce/testing/open-withdrawals";
import { clearFlagsCache } from "../core/flags";
import {
	PAYOUTS_NOT_BEFORE,
	type TradebotConfig,
	tradebotConfigFromEnv,
} from "./config";
import { PAYOUT_SENDING_MAX_MS } from "./payout-order";
import { payoutRefused } from "./payout-requirements";
import {
	claimPayout,
	payoutReady,
	recordPayoutSent,
	releasePayout,
	settlePayout,
} from "./payouts";
import {
	adminListPayouts,
	approvePayout,
	takeBackPayout,
} from "./payouts-admin";
import { listLeftoverOffers, listOpenPayouts } from "./payouts-open";
import { listGemPaymentsBehind } from "./refunds";

setupTestDb("payouts-review");
beforeAll(openWithdrawals);

const ID_BASE = 76_561_197_960_265_728n;
const OPEN = new Date(PAYOUTS_NOT_BEFORE.getTime() + 60_000);
const config: TradebotConfig = {
	...tradebotConfigFromEnv({}),
	enabled: true,
	payouts: { dailyRefined: 200, enabled: true, maxRefined: 50 },
};
const staff = {
	id: String(new mongoose.Types.ObjectId()),
	name: "Staff",
	steamId: "76561198000000009",
};

let seq = 7_000_000_000;
const nextId = () => {
	seq += 1;
	return String(seq);
};
const orderOf = (id: string) => ExchangeOrderModel.findById(id).lean();
const gemsOf = async (userId: mongoose.Types.ObjectId) =>
	(await profileOf(userId))?.gems;

async function withdrawal(refined = 3) {
	const userId = await makeUser({ gems: refined * 1000 });
	const steamId = (await profileOf(userId))?.steamId ?? "";
	const account = BigInt(steamId) - ID_BASE;
	await ProfileModel.updateOne(
		{ userId },
		{
			$set: {
				tradeUrl: `https://steamcommunity.com/tradeoffer/new/?partner=${account}&token=abcdEFGH`,
			},
		}
	);
	const { order } = await withdrawGems(userId, refined, crypto.randomUUID());
	return { id: order.id, steamId, userId };
}

async function claimed(refined = 3) {
	const w = await withdrawal(refined);
	await approvePayout(w.id, staff, config, OPEN);
	await claimPayout(config, OPEN);
	return w;
}

/** Given up by the bot with this reason. */
async function inReview(reason: string, offerIds?: string[]) {
	const w = await claimed();
	await releasePayout({ offerIds, orderId: w.id, reason }, OPEN);
	return w;
}

const offerFor = (orderId: string) => ({
	assetIds: [nextId(), nextId(), nextId()],
	orderId,
	tradeOfferId: nextId(),
});

const setSwitch = async (enabled: boolean) => {
	await FeatureFlagModel.updateOne(
		{ key: "botWithdrawals" },
		{ $set: { enabled } },
		{ upsert: true }
	);
};

beforeEach(async () => {
	await Promise.all([
		BanModel.deleteMany({}),
		ExchangeOrderModel.deleteMany({}),
		FeatureFlagModel.deleteMany({}),
		KeyPaymentModel.deleteMany({}),
		StockModel.deleteMany({}),
	]);
	clearFlagsCache();
	await StockModel.create({ priceCents: 4, quantity: 1000, type: "refined" });
});

describe("handing it to the bot again", () => {
	for (const reason of [
		"SEND_UNCLEAR",
		"OFFER_MISMATCH",
		"OFFER_EXISTS",
		"OFFER_REFUSED",
		"OFFER_INVALID",
		"TRADE_FAILED",
		"SOMETHING_NEW",
	]) {
		test(`${reason}: refused`, async () => {
			const w = await inReview(reason);
			await expect(
				approvePayout(w.id, staff, config, OPEN)
			).rejects.toMatchObject({ code: "PAYOUT_NOT_OPEN" });
			expect((await orderOf(w.id))?.payout).toMatchObject({
				reason,
				state: "review",
			});
			expect(await claimPayout(config, OPEN)).toBeNull();
		});
	}

	test("taken back by staff after the claim: refused", async () => {
		const w = await claimed();
		const later = new Date(OPEN.getTime() + PAYOUT_SENDING_MAX_MS + 1);
		await takeBackPayout(w.id, staff, later);
		await expect(
			approvePayout(w.id, staff, config, later)
		).rejects.toMatchObject({ code: "PAYOUT_NOT_OPEN" });
	});

	test("the offer was refused by the server: its id is kept, no second try", async () => {
		const w = await claimed();
		const offer = { ...offerFor(w.id), assetIds: [nextId()] };
		await expect(recordPayoutSent(offer, OPEN)).rejects.toMatchObject({
			code: "PAYOUT_MISMATCH",
		});
		await releasePayout({
			offerIds: [offer.tradeOfferId],
			orderId: w.id,
			reason: "OFFER_REFUSED",
		});
		await expect(
			approvePayout(w.id, staff, config, OPEN)
		).rejects.toMatchObject({ code: "PAYOUT_NOT_OPEN" });
		expect(await listLeftoverOffers(OPEN)).toMatchObject([
			{ orderId: w.id, tradeOfferId: offer.tradeOfferId },
		]);
	});

	for (const reason of BOT_PAYOUT_RETRY_REASONS) {
		test(`${reason}: allowed, the first claim still counts for the day`, async () => {
			const w = await inReview(reason);
			await approvePayout(w.id, staff, config, OPEN);
			expect((await orderOf(w.id))?.payout).toMatchObject({
				claimedAt: OPEN,
				state: "approved",
			});
			const other = await withdrawal();
			const tight = {
				...config,
				payouts: { ...config.payouts, dailyRefined: 5 },
			};
			// Its own earlier claim never blocks it, but it does block the next one.
			expect((await claimPayout(tight, OPEN))?.orderId).toBe(w.id);
			await recordPayoutSent(offerFor(w.id), OPEN);
			await approvePayout(other.id, staff, config, OPEN);
			expect(await claimPayout(tight, OPEN)).toBeNull();
		});

		test(`${reason} with an offer known: refused`, async () => {
			const w = await inReview(reason, [nextId()]);
			await expect(
				approvePayout(w.id, staff, config, OPEN)
			).rejects.toMatchObject({ code: "PAYOUT_NOT_OPEN" });
		});
	}

	test("nobody approves their own withdrawal", async () => {
		const w = await withdrawal();
		const self = { id: String(w.userId), name: "Me", steamId: w.steamId };
		await expect(approvePayout(w.id, self, config, OPEN)).rejects.toMatchObject(
			{ code: "PAYOUT_OWN", status: 403 }
		);
		expect((await orderOf(w.id))?.payout).toBeUndefined();
		const mine = await adminListPayouts(config, OPEN, self.id);
		expect(mine.items[0]?.canApprove).toBe(false);
		const theirs = await adminListPayouts(config, OPEN, staff.id);
		expect(theirs.items[0]?.canApprove).toBe(true);
	});
});

describe("offers that do not pay it", () => {
	test("never give the gems back by themselves", async () => {
		const w = await claimed();
		const offerId = nextId();
		expect(
			await releasePayout({
				offerIds: [offerId],
				orderId: w.id,
				reason: "ESCROW",
			})
		).toEqual({ state: "review" });
		expect(await gemsOf(w.userId)).toBe(0);
	});

	test("a second offer does not stop the recorded one", async () => {
		const w = await claimed();
		const offer = offerFor(w.id);
		await recordPayoutSent(offer, OPEN);
		const second = nextId();
		expect(
			await releasePayout({
				offerIds: [second],
				orderId: w.id,
				reason: "OFFER_REFUSED",
			})
		).toEqual({ state: "sent" });
		expect((await listOpenPayouts())[0]?.tradeOfferId).toBe(offer.tradeOfferId);
		expect((await listLeftoverOffers(OPEN)).map((o) => o.tradeOfferId)).toEqual(
			[second]
		);
	});

	test("are kept on a withdrawal that is closed, and change nothing else", async () => {
		const w = await inReview("SEND_UNCLEAR");
		const looked = { checkedOnSteam: true, orderId: w.id };
		await processOrders("refund", looked, staff);
		const late = nextId();
		expect(
			await releasePayout({
				offerIds: [late],
				orderId: w.id,
				reason: "OFFER_REFUSED",
			})
		).toEqual({ state: "returned" });
		expect(await orderOf(w.id)).toMatchObject({
			payout: { offerIds: [late], reason: "SEND_UNCLEAR", state: "returned" },
			status: "refunded",
		});
		expect(await gemsOf(w.userId)).toBe(3000);
	});
});

describe("closing one by hand", () => {
	test("needs a look on Steam when an offer may exist, and logs it", async () => {
		const offerId = nextId();
		const w = await inReview("OFFER_MISMATCH", [offerId]);
		const check = { id: w.id, offerIds: [offerId], reason: "OFFER_MISMATCH" };
		for (const action of ["refund", "fail", "deliver"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one order, tried in turn
			await expect(
				processOrders(action, { orderId: w.id }, staff)
			).rejects.toMatchObject({
				code: "STEAM_CHECK_REQUIRED",
				details: { orders: [check] },
				status: 409,
			});
		}
		expect((await orderOf(w.id))?.status).toBe("pending");
		expect(await gemsOf(w.userId)).toBe(0);
		expect(
			(await previewOrders("refund", { orderId: w.id })).steamCheck
		).toEqual([check]);

		const looked = { checkedOnSteam: true, orderId: w.id };
		await processOrders("refund", looked, staff);
		expect(await gemsOf(w.userId)).toBe(3000);
		const order = await orderOf(w.id);
		expect(order?.payout?.steamCheckedAt).toBeInstanceOf(Date);
		expect(String(order?.payout?.steamCheckedById)).toBe(staff.id);
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: `checked on Steam.*${w.id}.*${offerId}` },
			})
		).toBe(1);
	});

	test("needs none when the bot never had it, or made no offer", async () => {
		const byHand = await withdrawal();
		await processOrders("deliver", { orderId: byHand.id }, staff);
		expect((await orderOf(byHand.id))?.status).toBe("delivered");
		const w = await inReview("NO_METAL");
		expect(
			(await previewOrders("refund", { orderId: w.id })).steamCheck
		).toEqual([]);
		await processOrders("refund", { orderId: w.id }, staff);
		expect(await gemsOf(w.userId)).toBe(3000);
	});
});

describe("the staff list", () => {
	test("shows a ban, what is owed, the offers and whether to look on Steam", async () => {
		const offerId = nextId();
		const w = await inReview("OFFER_EXISTS", [offerId]);
		const clean = await withdrawal();
		await BanModel.collection.insertOne({
			createdAt: new Date(),
			permanent: true,
			reason: "test",
			steamId: w.steamId,
		});
		await LedgerEntryModel.create(
			[700, 300].map((owed) => ({
				balanceAfter: 0,
				currency: "gems" as const,
				delta: 0,
				meta: { owed },
				reason: "exchange.bot-reversed-owed",
				userId: w.userId,
			}))
		);
		const { items } = await adminListPayouts(config, OPEN, staff.id);
		const row = (id: string) => items.find((i) => i.id === id);
		expect(row(w.id)).toMatchObject({
			banned: true,
			canApprove: false,
			offerIds: [offerId],
			owed: { credits: 0, gems: 1000 },
			reason: "OFFER_EXISTS",
			steamCheck: true,
		});
		expect(row(clean.id)).toMatchObject({
			banned: false,
			canApprove: true,
			offerIds: [],
			owed: { credits: 0, gems: 0 },
			steamCheck: false,
		});
	});
});

describe("while the sent offer waits for the player", () => {
	const sent = async () => {
		const w = await claimed();
		const offer = offerFor(w.id);
		await recordPayoutSent(offer, OPEN);
		return { ...w, offerId: offer.tradeOfferId };
	};
	const refused = async (orderId: string, offerId: string) =>
		(await payoutRefused(orderId, offerId, OPEN)).refused;

	test("it comes back when a requirement is missing now", async () => {
		const w = await sent();
		expect(await refused(w.id, w.offerId)).toBe(false);
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: w.steamId,
		});
		expect(await refused(w.id, w.offerId)).toBe(true);
		// Only the offer on the order is asked about, and nothing changes here.
		expect(await refused(w.id, nextId())).toBe(false);
		expect((await orderOf(w.id))?.payout?.state).toBe("sent");
	});

	test("no answer from Steam, or the switch off, leaves it out", async () => {
		const w = await sent();
		await SteamBanCheckModel.deleteMany({});
		setSteamBanReader(() => Promise.reject(new Error("Steam is down")));
		try {
			expect(await refused(w.id, w.offerId)).toBe(false);
		} finally {
			await openWithdrawals();
		}
		await setSwitch(false);
		expect(await refused(w.id, w.offerId)).toBe(false);
	});

	test("the bot reads the player's own recent gem payments, checked or not", async () => {
		const w = await claimed();
		const other = await withdrawal();
		const DAY = 86_400_000;
		const payment = (over: Record<string, unknown>) => ({
			orderId: new mongoose.Types.ObjectId(),
			product: "gems",
			receivedAt: new Date(OPEN.getTime() - DAY),
			source: "bot",
			tradeOfferId: nextId(),
			userId: w.userId,
			verifiedAt: OPEN,
			...over,
		});
		const recent = payment({});
		await KeyPaymentModel.collection.insertMany([
			recent,
			payment({ product: "credits" }),
			payment({ receivedAt: new Date(OPEN.getTime() - 40 * DAY) }),
			payment({ refund: { flaggedAt: OPEN, revokedAmount: 5000 } }),
			payment({ userId: other.userId }),
		]);
		expect(await listGemPaymentsBehind(w.id, OPEN)).toMatchObject([
			{ tradeOfferId: recent.tradeOfferId },
		]);
		// More than it can list is no answer, never a part of them.
		await KeyPaymentModel.collection.insertOne(payment({}));
		expect(await listGemPaymentsBehind(w.id, OPEN, 2)).toHaveLength(2);
		await expect(listGemPaymentsBehind(w.id, OPEN, 1)).rejects.toMatchObject({
			code: "TOO_MANY_PAYMENTS",
		});
	});
});

describe("the switch in /admin/flags", () => {
	test("off stops approvals, claims and sends at once; a sent offer still ends", async () => {
		const out = await claimed();
		const offer = offerFor(out.id);
		await recordPayoutSent(offer, OPEN);
		const next = await withdrawal();
		await approvePayout(next.id, staff, config, OPEN);
		const third = await withdrawal();

		await setSwitch(false);
		expect(await claimPayout(config, OPEN)).toBeNull();
		await expect(
			approvePayout(third.id, staff, config, OPEN)
		).rejects.toMatchObject({ code: "PAYOUTS_OFF" });
		expect((await adminListPayouts(config, OPEN)).enabled).toBe(false);
		expect(await listOpenPayouts()).toHaveLength(1);
		expect(
			await settlePayout({
				orderId: out.id,
				reason: "DECLINED",
				result: "failed",
				tradeOfferId: offer.tradeOfferId,
			})
		).toMatchObject({ duplicate: false, state: "returned" });

		await setSwitch(true);
		expect((await claimPayout(config, OPEN))?.orderId).toBe(next.id);
	});

	test("is asked once more right before the offer", async () => {
		const w = await claimed();
		expect(await payoutReady(w.id, config, OPEN)).toEqual({ ready: true });
		await setSwitch(false);
		expect(await payoutReady(w.id, config, OPEN)).toEqual({ ready: false });
		await setSwitch(true);
		const later = new Date(OPEN.getTime() + PAYOUT_SENDING_MAX_MS + 1);
		await takeBackPayout(w.id, staff, later);
		expect(await payoutReady(w.id, config, OPEN)).toEqual({ ready: false });
	});
});
