// Payments and gifts the bot reads on Steam again: a trade Steam never answers
// for goes to the back of the row, so later ones are still looked at.
import { beforeEach, expect, test } from "bun:test";
import { KeyPaymentModel, mongoose, TradeBotDonationModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { listPaymentsToVerify } from "./payments-verify";
import { recordTradeVerification } from "./refunds";
import { TRADE_STATUS } from "./trade-states";

setupTestDb("payments-verify");

const DAY = 86_400_000;
const NOW = new Date("2026-12-28T12:00:00Z");
const later = (days: number) => new Date(NOW.getTime() + days * DAY);
const STEAM_ID = "76561198000000077";

/** Received one minute after the other, each checked when it came in. */
const received = (minute: number) => {
	const at = new Date(NOW.getTime() + minute * 60_000);
	return { receivedAt: at, verifiedAt: at };
};

async function payment(minute: number) {
	const tradeOfferId = String(7_000_000_000 + minute);
	await KeyPaymentModel.create({
		...received(minute),
		keys: 2,
		orderId: new mongoose.Types.ObjectId(),
		source: "bot",
		steamId: STEAM_ID,
		tradeOfferId,
		userId: new mongoose.Types.ObjectId(),
	});
	return tradeOfferId;
}

async function gift(minute: number) {
	const _id = String(8_000_000_000 + minute);
	await TradeBotDonationModel.create({
		...received(minute),
		_id,
		state: "received",
		steamId: STEAM_ID,
	});
	return _id;
}

beforeEach(async () => {
	await Promise.all([
		KeyPaymentModel.deleteMany({}),
		TradeBotDonationModel.deleteMany({}),
	]);
});

test.each([
	["payments", payment],
	["gifts", gift],
] as const)(
	"%s without an answer do not hold back the others",
	async (_name, add) => {
		const ids = [await add(0), await add(1), await add(2)];
		const seen: string[] = [];
		for (const hour of [0, 1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: one look after the other
			const rows = await listPaymentsToVerify(later(2 + hour / 24), 1);
			seen.push(...rows.map((row) => row.tradeOfferId));
		}
		expect(seen).toEqual(ids);
		// None was answered for, so all are still due.
		const due = await listPaymentsToVerify(later(2.5));
		expect(due.map((row) => row.tradeOfferId)).toEqual(ids);
	}
);

test("one that was answered for is not due again before the next day", async () => {
	const tradeOfferId = await payment(0);
	expect(await listPaymentsToVerify(later(2))).toHaveLength(1);
	await recordTradeVerification(
		{ tradeOfferId, tradeStatus: TRADE_STATUS.Complete },
		later(2)
	);
	expect(await listPaymentsToVerify(later(2.5))).toEqual([]);
	expect(await listPaymentsToVerify(later(3.1))).toHaveLength(1);
});
