// What the player is told while the bot handles an order: saved in one commit
// with the step itself. The bot reports a step again when the answer was lost,
// and a step that is stored already tells nobody.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import { KeyPaymentOrderModel, NotificationModel } from "@hype/db";

import type { TradebotConfig } from "./config";
import {
	claimOrderOffer,
	recordOrderOfferSent,
	releaseOrderOffer,
} from "./order-offers";
import { createOrder, getCurrentOrder } from "./orders";
import { recordEscrow } from "./trade-cases";
import {
	acceptedOrder,
	config as codeConfig,
	makeUser,
	nextOfferId,
	registerTradebotSuite,
} from "./tradebot.fixtures";

registerTradebotSuite();

const config: TradebotConfig = {
	...codeConfig,
	orderOffers: { enabled: true, maxOpen: 200 },
};

type UserId = Awaited<ReturnType<typeof makeUser>>["userId"];

const noticesOf = (recipientId: UserId, type: string) =>
	NotificationModel.countDocuments({ recipientId, type });

/** Runs `step` while the database stops answering right when the player is told. */
async function failsAtTheNotice(step: () => Promise<unknown>): Promise<void> {
	const broken = spyOn(NotificationModel, "create").mockImplementationOnce(
		(() => Promise.reject(new Error("connection lost"))) as never
	);
	try {
		await expect(step()).rejects.toThrow("connection lost");
	} finally {
		broken.mockRestore();
	}
}

/** An order the bot has taken and is making the offer for. */
async function takenOrder() {
	const user = await makeUser();
	const { order } = await createOrder(user.userId, { months: 1 }, config);
	expect((await claimOrderOffer(config))?.orderId).toBe(order.id);
	const offerState = async () =>
		(await getCurrentOrder(user.userId, config))?.botOffer?.state;
	return { offerState, orderId: order.id, userId: user.userId };
}

// A claim takes the oldest order of anyone.
beforeEach(async () => {
	await KeyPaymentOrderModel.deleteMany({});
});

describe("a step and its notice are saved together", () => {
	test("the offer is on Steam: told once, also after a failure in between", async () => {
		const { offerState, orderId, userId } = await takenOrder();
		const report = { orderId, tradeOfferId: nextOfferId() };
		await failsAtTheNotice(() => recordOrderOfferSent(report));
		expect(await offerState()).toBe("sending");
		expect(await recordOrderOfferSent(report)).toEqual({ keep: true });
		expect(await recordOrderOfferSent(report)).toEqual({ keep: true });
		expect(await offerState()).toBe("sent");
		expect(await noticesOf(userId, "tradebot.offer")).toBe(1);
	});

	test("the bot could not make an offer: told once, also after a failure in between", async () => {
		const { offerState, orderId, userId } = await takenOrder();
		const report = { orderId, reason: "NO_TRADE_LINK" };
		await failsAtTheNotice(() => releaseOrderOffer(report));
		expect(await offerState()).toBe("sending");
		expect(await releaseOrderOffer(report)).toEqual({ released: true });
		expect(await releaseOrderOffer(report)).toEqual({ released: false });
		expect(await offerState()).toBe("failed");
		expect(await noticesOf(userId, "tradebot.offer")).toBe(1);
	});

	test("Steam holds the trade: told once, also after a failure in between", async () => {
		const { order, tradeOfferId, user } = await acceptedOrder();
		const report = { days: 15, orderId: order.id, tradeOfferId };
		await failsAtTheNotice(() => recordEscrow(report));
		expect(
			(await getCurrentOrder(user.userId, config))?.lastDecline
		).toBeNull();
		expect(await recordEscrow(report)).toEqual({ marked: true });
		expect(await recordEscrow(report)).toEqual({ marked: false });
		expect(await noticesOf(user.userId, "tradebot.escrow")).toBe(1);
	});
});
