// An accepted trade that Steam never finishes: staff hear about it after a day,
// and nothing is given back before they looked on Steam (#4767).
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	ExchangeOrderModel,
	mongoose,
	ProfileModel,
	StockModel,
} from "@hype/db";
import { withdrawGems } from "../commerce/exchange";
import { processOrders } from "../commerce/exchange-admin";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { openWithdrawals } from "../commerce/testing/open-withdrawals";
import {
	PAYOUTS_NOT_BEFORE,
	type TradebotConfig,
	tradebotConfigFromEnv,
} from "./config";
import { PAYOUT_NO_END_MS } from "./payout-order";
import {
	claimPayout,
	recordPayoutAccepted,
	recordPayoutSent,
	settlePayout,
} from "./payouts";
import {
	adminListPayouts,
	approvePayout,
	payoutsWithoutEnd,
	takeBackPayout,
} from "./payouts-admin";
import { listOpenPayouts } from "./payouts-open";

setupTestDb("payouts-no-end");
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

let seq = 8_000_000_000;
const nextId = () => {
	seq += 1;
	return String(seq);
};
const stateOf = async (id: string) =>
	(await ExchangeOrderModel.findById(id).lean())?.payout?.state;
const gemsOf = async (w: { userId: mongoose.Types.ObjectId }) =>
	(await profileOf(w.userId))?.gems;

/** A withdrawal of 3 metal (3,000 gems) with its offer on Steam. */
async function sent() {
	const userId = await makeUser({ gems: 3000 });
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
	const { order } = await withdrawGems(userId, 3, crypto.randomUUID());
	await approvePayout(order.id, staff, config, OPEN);
	await claimPayout(config, OPEN);
	const tradeOfferId = nextId();
	await recordPayoutSent(
		{
			assetIds: [nextId(), nextId(), nextId()],
			orderId: order.id,
			tradeOfferId,
		},
		OPEN
	);
	return { id: order.id, tradeOfferId, userId };
}

const delivered = (w: { id: string; tradeOfferId: string }) =>
	({
		orderId: w.id,
		result: "delivered",
		tradeId: `9${w.tradeOfferId}`,
		tradeOfferId: w.tradeOfferId,
		tradeStatus: 3,
	}) as const;

beforeEach(async () => {
	await Promise.all([
		ExchangeOrderModel.deleteMany({}),
		StockModel.deleteMany({}),
	]);
	await StockModel.create({ priceCents: 4, quantity: 1000, type: "refined" });
});

describe("an accepted trade without an end", () => {
	const report = (w: { id: string; tradeOfferId: string }, held = false) => ({
		held,
		orderId: w.id,
		tradeOfferId: w.tradeOfferId,
	});
	const dayLater = new Date(OPEN.getTime() + PAYOUT_NO_END_MS);
	const rowOf = async (now: Date) =>
		(await adminListPayouts(config, now)).items[0];

	test("needs staff a day after the first report, and gives nothing back", async () => {
		const w = await sent();
		expect((await listOpenPayouts())[0]?.accepted).toBe(false);
		expect(await recordPayoutAccepted(report(w), OPEN)).toEqual({
			recorded: true,
		});
		const hourLater = new Date(OPEN.getTime() + 3_600_000);
		expect(await recordPayoutAccepted(report(w), hourLater)).toEqual({
			recorded: false,
		});
		expect((await listOpenPayouts())[0]?.accepted).toBe(true);

		const before = new Date(dayLater.getTime() - 1);
		expect(await payoutsWithoutEnd(before)).toEqual([]);
		expect((await rowOf(before))?.noEndSince).toBeNull();
		await expect(takeBackPayout(w.id, staff, before)).rejects.toMatchObject({
			code: "PAYOUT_BUSY",
		});

		expect(await payoutsWithoutEnd(dayLater)).toEqual([w.id]);
		expect((await rowOf(dayLater))?.noEndSince).toBe(OPEN.toISOString());
		expect(await gemsOf(w)).toBe(0);
		expect(await stateOf(w.id)).toBe("sent");
	});

	test("still ends by itself when Steam finishes it", async () => {
		const w = await sent();
		await recordPayoutAccepted(report(w), OPEN);
		await settlePayout(delivered(w), dayLater);
		expect(await payoutsWithoutEnd(dayLater)).toEqual([]);
		expect((await rowOf(dayLater))?.noEndSince).toBeNull();
	});

	test("does not count while Steam holds it, or for another offer", async () => {
		const w = await sent();
		await recordPayoutAccepted(report({ ...w, tradeOfferId: nextId() }), OPEN);
		expect(await payoutsWithoutEnd(dayLater)).toEqual([]);
		await recordPayoutAccepted(report(w), OPEN);
		await recordPayoutAccepted(report(w, true), OPEN);
		expect(await payoutsWithoutEnd(dayLater)).toEqual([]);
	});

	test("staff take it back and close it only after a look on Steam", async () => {
		const w = await sent();
		await recordPayoutAccepted(report(w), OPEN);
		expect(await takeBackPayout(w.id, staff, dayLater)).toEqual({
			state: "review",
		});
		expect(await gemsOf(w)).toBe(0);
		expect(await listOpenPayouts()).toEqual([]);
		await expect(
			processOrders("refund", { orderId: w.id }, staff)
		).rejects.toMatchObject({
			code: "STEAM_CHECK_REQUIRED",
			details: { orders: [{ accepted: true, id: w.id }] },
			message: expect.stringContaining("how that trade ended"),
		});
		await processOrders(
			"refund",
			{ checkedOnSteam: true, orderId: w.id },
			staff
		);
		expect(await gemsOf(w)).toBe(3000);
	});
});
