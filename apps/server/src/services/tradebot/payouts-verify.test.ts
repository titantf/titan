// Withdrawals after their delivery: one that Steam takes back is marked once,
// with one notice and one staff alert, and nothing is paid or sent again.
// Nothing reaches Discord: every request is a fake.
import { beforeEach, describe, expect, test } from "bun:test";
import {
	DiscordFeedPostModel,
	ExchangeOrderModel,
	NotificationModel,
	StockModel,
} from "@hype/db";

import {
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../commerce/test-helpers";
import { tradebotConfigFromEnv } from "./config";
import { claimPayout, releasePayout, settlePayout } from "./payouts";
import { adminListPayouts } from "./payouts-admin";
import {
	listDeliveredPayouts,
	recordPayoutVerification,
} from "./payouts-verify";
import { TRADE_STATUS } from "./trade-states";

setupTestDb("payouts-verify");

const DAY = 86_400_000;
const NOW = new Date("2026-12-28T12:00:00Z");
const later = (days: number) => new Date(NOW.getTime() + days * DAY);

let seq = 6_000_000_000;

function discord() {
	const posts: string[] = [];
	return {
		deps: {
			fallback: null,
			fetchImpl: (_url: string, init: RequestInit) => {
				if (init.method === "POST" && init.body) {
					posts.push(String(init.body));
				}
				return Promise.resolve(Response.json({ id: "42" }));
			},
			target: {
				channelId: "123456789012345678",
				kind: "bot" as const,
				token: "bot-token",
			},
		},
		posts,
	};
}

/** A withdrawal whose offer is out. */
async function sent() {
	const userId = await makeUser({ gems: 500 });
	const steamId = (await profileOf(userId))?.steamId ?? "";
	seq += 1;
	const tradeOfferId = String(seq);
	const order = await ExchangeOrderModel.create({
		amount: 27,
		date: NOW,
		gemsSpent: 3000,
		payout: {
			approvedAt: NOW,
			approvedById: userId,
			claimedAt: NOW,
			sentAt: NOW,
			state: "sent",
			tradeOfferId,
		},
		status: "pending",
		steamId,
		type: "Withdraw Gems",
		userId,
	});
	return { orderId: String(order._id), tradeOfferId, userId };
}

/** One the bot delivered at `NOW`. */
async function delivered() {
	const w = await sent();
	await settlePayout(
		{
			orderId: w.orderId,
			result: "delivered",
			tradeId: `9${w.tradeOfferId}`,
			tradeOfferId: w.tradeOfferId,
			tradeStatus: TRADE_STATUS.Complete,
		},
		NOW
	);
	return w;
}

type Withdrawal = Awaited<ReturnType<typeof sent>>;
const report = (
	{ orderId, tradeOfferId }: Withdrawal,
	tradeStatus: number,
	offerState?: number
) => ({ offerState, orderId, tradeOfferId, tradeStatus });

const orderOf = (w: Withdrawal) =>
	ExchangeOrderModel.findById(w.orderId).lean();
const dueAt = async (now: Date) =>
	(await listDeliveredPayouts(now)).map((p) => p.orderId);
const noticesOf = (w: Withdrawal) =>
	NotificationModel.countDocuments({
		recipientId: w.userId,
		type: "tradebot.reversed",
	});
const stock = async () =>
	(await StockModel.findOne({ type: "refined" }).lean())?.quantity;

beforeEach(async () => {
	await Promise.all([
		DiscordFeedPostModel.deleteMany({}),
		ExchangeOrderModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		StockModel.deleteMany({}),
	]);
	await StockModel.create({ priceCents: 4, quantity: 1000, type: "refined" });
});

describe("a withdrawal that Steam reverses", () => {
	test("is marked once, with one alert, also when the check runs twice", async () => {
		const w = await delivered();
		const { deps, posts } = discord();
		const before = {
			gems: (await profileOf(w.userId))?.gems,
			stock: await stock(),
		};
		const back = report(w, TRADE_STATUS.FullSupportRollback, 3);

		const { failed, ok } = await race(4, () =>
			recordPayoutVerification(back, later(2), deps)
		);
		expect(failed).toHaveLength(0);
		expect(ok).toEqual(ok.map(() => ({ reversed: true })));
		await recordPayoutVerification(back, later(3), deps);

		const order = await orderOf(w);
		expect(order?.status).toBe("delivered");
		expect(order?.payout).toMatchObject({
			reason: "STEAM_ROLLBACK",
			reversedAt: later(2),
			state: "reversed",
			tradeStatus: TRADE_STATUS.FullSupportRollback,
		});
		expect(posts).toHaveLength(1);
		expect(posts[0]).toContain("A delivered withdrawal was reversed");
		expect(posts[0]).not.toContain(w.orderId);
		expect(await noticesOf(w)).toBe(1);

		// Nothing is paid back, sent again or looked at again.
		expect({
			gems: (await profileOf(w.userId))?.gems,
			stock: await stock(),
		}).toEqual(before);
		expect(await dueAt(later(5))).toEqual([]);
		const config = tradebotConfigFromEnv({});
		expect(
			await claimPayout({ ...config, enabled: true }, later(5))
		).toBeNull();
	});

	test("is also seen on the offer, and stays reversed whatever comes later", async () => {
		const w = await delivered();
		const { deps, posts } = discord();
		await recordPayoutVerification(
			report(w, TRADE_STATUS.Complete, 8),
			later(1),
			deps
		);
		await recordPayoutVerification(
			report(w, TRADE_STATUS.Complete, 3),
			later(2),
			deps
		);
		expect((await orderOf(w))?.payout?.state).toBe("reversed");
		expect(posts).toHaveLength(1);
	});

	test("is marked when Discord is off", async () => {
		const w = await delivered();
		await recordPayoutVerification(
			report(w, TRADE_STATUS.EscrowRollback),
			later(1),
			{ fallback: null, target: null }
		);
		expect((await orderOf(w))?.payout?.state).toBe("reversed");
		expect(await noticesOf(w)).toBe(1);
	});

	test("stays in the staff list behind many newer ones", async () => {
		const w = await delivered();
		const { deps } = discord();
		await recordPayoutVerification(
			report(w, TRADE_STATUS.Failed),
			later(1),
			deps
		);
		await delivered();
		const newest = await delivered();
		const { items } = await adminListPayouts(
			tradebotConfigFromEnv({}),
			later(1),
			undefined,
			1
		);
		expect(items.map((i) => [i.id, i.state])).toEqual([
			[newest.orderId, "done"],
			[w.orderId, "reversed"],
		]);
	});
});

test("an open withdrawal stays in the staff list behind many newer ones", async () => {
	const w = await sent();
	await releasePayout({ orderId: w.orderId, reason: "OFFER_INVALID" }, NOW);
	await delivered();
	const newest = await delivered();
	const { items } = await adminListPayouts(
		tradebotConfigFromEnv({}),
		later(1),
		undefined,
		1
	);
	expect(items.map((i) => [i.id, i.state])).toEqual([
		[newest.orderId, "done"],
		[w.orderId, "review"],
	]);
});

describe("a withdrawal that stays complete", () => {
	test("is left alone, and due again after a day, for 30 days", async () => {
		const w = await delivered();
		const { deps, posts } = discord();
		expect(await dueAt(later(1))).toEqual([w.orderId]);
		expect(
			await recordPayoutVerification(
				report(w, TRADE_STATUS.Complete, 3),
				later(1),
				deps
			)
		).toEqual({ reversed: false });

		expect((await orderOf(w))?.payout?.state).toBe("done");
		expect(posts).toHaveLength(0);
		expect(await noticesOf(w)).toBe(0);
		expect(await dueAt(later(1.5))).toEqual([]);
		expect(await dueAt(later(2.1))).toEqual([w.orderId]);
		expect(await dueAt(later(30.1))).toEqual([]);
	});
});

test("trades without an answer do not hold back the others", async () => {
	const ids = [
		(await delivered()).orderId,
		(await delivered()).orderId,
		(await delivered()).orderId,
	];
	const seen: string[] = [];
	for (const hour of [0, 1, 2]) {
		// biome-ignore lint/performance/noAwaitInLoops: one look after the other
		const rows = await listDeliveredPayouts(later(1 + hour / 24), 1);
		seen.push(...rows.map((row) => row.orderId));
	}
	expect(seen).toEqual(ids);
	expect(await dueAt(later(1.5))).toEqual(ids);
});

describe("a withdrawal the bot did not deliver", () => {
	test("is never looked at: its offer says nothing about the delivery", async () => {
		const open = await sent();
		const byHand = await sent();
		await releasePayout({
			orderId: byHand.orderId,
			reason: "OFFER_MISMATCH",
		});
		await ExchangeOrderModel.updateOne(
			{ _id: byHand.orderId },
			{ $set: { handledAt: NOW, "payout.state": "done", status: "delivered" } }
		);
		expect(await dueAt(later(1))).toEqual([]);
		for (const w of [open, byHand]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await expect(
				recordPayoutVerification(report(w, TRADE_STATUS.Failed, 6), later(1))
			).rejects.toMatchObject({ code: "PAYOUT_NOT_DELIVERED", status: 409 });
		}
	});
});
