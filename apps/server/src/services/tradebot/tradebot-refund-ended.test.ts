// A trade with the bot that is refunded after staff ended the Titan+ it gave
// (#6163): the ended time is not taken a second time.
import { describe, expect, test } from "bun:test";
import { KeyPaymentModel, PLUS_MONTH_MS, ProfileModel } from "@hype/db";

import { extendPlus } from "../commerce/plus";
import { plusEndsOf } from "../commerce/plus-ends";
import { endPlus } from "../commerce/subscriber-end";
import { fulfilOrder } from "./fulfil";
import { adminFlagRefund } from "./refunds";
import {
	acceptedOrder,
	assets,
	botFulfil,
	config,
	ObjectId,
	profileOf,
	registerTradebotSuite,
} from "./tradebot.fixtures";

registerTradebotSuite();

const DAY = 86_400_000;
/** Tolerance for "now" moving between the calls and the assertions. */
const SLACK = 60_000;

/** Titan+ paid with keys, a day of it used, then ended by staff. */
async function endedPayment() {
	const { order, tradeOfferId, user } = await acceptedOrder(1);
	const { payment } = await fulfilOrder(
		botFulfil(order.id, tradeOfferId, assets(2)),
		config
	);
	await ProfileModel.updateOne(
		{ userId: user.userId },
		{ $set: { plusUntil: new Date(Date.now() + payment.grantedMs - DAY) } }
	);
	await endPlus({
		actor: { id: new ObjectId(), name: "Staff" },
		reason: "test",
		userId: String(user.userId),
	});
	return { payment, userId: user.userId };
}

const untilOf = async (userId: InstanceType<typeof ObjectId>) =>
	(await profileOf(userId))?.plusUntil?.getTime() ?? 0;

describe("refund of a payment whose Titan+ staff ended", () => {
	test("takes only the used part from later time, once", async () => {
		const { payment, userId } = await endedPayment();
		const [ended] = await plusEndsOf(userId);
		expect(
			Math.abs((ended?.takenMs ?? 0) - (payment.grantedMs - DAY))
		).toBeLessThan(SLACK);
		const later = (await extendPlus(userId, 3 * PLUS_MONTH_MS)).getTime();
		const flag = () =>
			adminFlagRefund(payment.id, new ObjectId(), {
				note: "keys returned",
				revokePlus: true,
			});
		await flag();
		const until = await untilOf(userId);
		expect(Math.abs(until - (later - DAY))).toBeLessThan(SLACK);
		expect((await plusEndsOf(userId))[0]?.takenMs).toBe(0);
		const row = await KeyPaymentModel.findById(payment.id).lean();
		expect(row?.refund?.endedMs).toBe(ended?.takenMs);
		await expect(flag()).rejects.toMatchObject({ code: "ALREADY_FLAGGED" });
		expect(await untilOf(userId)).toBe(until);
	});

	test("a plain flag clears the end too, and a later revoke knows it", async () => {
		const { payment, userId } = await endedPayment();
		const later = (await extendPlus(userId, 3 * PLUS_MONTH_MS)).getTime();
		const flag = (revokePlus: boolean) =>
			adminFlagRefund(payment.id, new ObjectId(), {
				note: "disputed",
				revokePlus,
			});
		await flag(false);
		expect((await plusEndsOf(userId))[0]?.takenMs).toBe(0);
		expect(await untilOf(userId)).toBe(later);
		await flag(true);
		expect(Math.abs((await untilOf(userId)) - (later - DAY))).toBeLessThan(
			SLACK
		);
	});
});
