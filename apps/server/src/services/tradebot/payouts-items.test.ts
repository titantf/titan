// Withdrawals of picked TF2 items on the bot's side (#524): only a bot that
// knows items gets one, it must send exactly the copies the player paid for,
// the requirements are checked again, and gems come back once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { botPayoutOrderSchema } from "@hype/contracts/bot-exchange";
import {
	ExchangeOrderModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StockModel,
	WITHDRAWAL_SETTINGS_KEY,
	WithdrawalSettingsModel,
} from "@hype/db";

import { orderHistory, withdrawGems } from "../commerce/exchange";
import { processOrders } from "../commerce/exchange-admin";
import { withdrawStock } from "../commerce/item-stock";
import { withdrawItems } from "../commerce/item-withdraw";
import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import {
	botConfig,
	botHolds,
	closeBotStock,
	openBotStock,
	setPrice,
} from "../commerce/testing/bot-stock";
import { openWithdrawals } from "../commerce/testing/open-withdrawals";
import {
	giveTestTradeBan,
	rateTestPlayer,
} from "../commerce/testing/trade-standing";
import { linkFor } from "../core/notifications";
import { offerLink, scattergun } from "../tf2/trading/testing/board";
import { DEFINDEX } from "../tf2/trading/testing/fixture-catalog";
import { reservedAssetIds } from "./payout-order";
import {
	claimPayout,
	payoutReady,
	recordPayoutActive,
	recordPayoutSent,
	releasePayout,
	settlePayout,
} from "./payouts";
import { adminListPayouts, approvePayout } from "./payouts-admin";
import { listLeftoverOffers, listOpenPayouts } from "./payouts-open";

setupTestDb("payouts-items");
beforeAll(openWithdrawals);
afterAll(closeBotStock);

/** The copies one order holds; each costs 2,000 gems. */
const GUNS = ["101", "102"];
const GEMS = 4000;
const OFFER = "7000000001";
const metalOnly = {
	...botConfig,
	payouts: { ...botConfig.payouts, items: false },
};
const staff = {
	id: String(new mongoose.Types.ObjectId()),
	name: "Staff",
	steamId: "76561198000000009",
};

type Order = Awaited<ReturnType<typeof approved>>;

/** A player who picked both guns, handed over to the bot by staff. */
async function approved(config = botConfig) {
	const userId = await makeUser({ gems: GEMS });
	const steamId = (await profileOf(userId))?.steamId ?? "";
	await ProfileModel.updateOne(
		{ userId },
		{ $set: { tradeUrl: offerLink(steamId) } }
	);
	const [gun] = (await withdrawStock(botConfig)).items;
	const { order } = await withdrawItems(
		botConfig,
		userId,
		{ items: [{ key: gun?.key ?? "", quantity: 2 }], total: GEMS },
		crypto.randomUUID()
	);
	await approvePayout(order.id, staff, config);
	return { id: order.id, steamId, userId };
}

const claim = (items = true) => claimPayout(botConfig, new Date(), items);

const send = (order: Order, assetIds = GUNS) =>
	recordPayoutSent({ assetIds, orderId: order.id, tradeOfferId: OFFER });

async function sent() {
	const order = await approved();
	await claim();
	await send(order);
	return order;
}

const stored = (order: Order) => ExchangeOrderModel.findById(order.id).lean();
const gemsOf = async (order: Order) => (await profileOf(order.userId))?.gems;
/** What the player reads about the order. */
const readOrder = async (order: Order) =>
	(await orderHistory(order.userId, "all", 1, 10)).items[0];
const deliveryOf = async (order: Order) => (await readOrder(order))?.delivery;

beforeEach(async () => {
	await Promise.all([
		ExchangeOrderModel.deleteMany({}),
		NotificationModel.deleteMany({}),
	]);
	await openBotStock();
	await setPrice({ defindex: DEFINDEX.scattergun }, 18);
	await botHolds(GUNS.map((id) => scattergun(id)));
});

describe("handing it to the bot", () => {
	test("a bot that does not know items is never given one, and gets the metal behind it", async () => {
		const order = await approved();
		expect(await claim(false)).toBeNull();
		expect((await stored(order))?.payout?.state).toBe("approved");

		const other = await makeUser({ gems: 1000 });
		const steamId = (await profileOf(other))?.steamId ?? "";
		await ProfileModel.updateOne(
			{ userId: other },
			{ $set: { tradeUrl: offerLink(steamId) } }
		);
		const metal = await withdrawGems(other, 1, crypto.randomUUID());
		await approvePayout(metal.order.id, staff, botConfig);
		expect(await claim(false)).toMatchObject({
			orderId: metal.order.id,
			refined: 1,
		});
		expect(await listOpenPayouts(false)).toHaveLength(1);
	});

	test("with items switched off, one stays where it is", async () => {
		await expect(approved(metalOnly)).rejects.toMatchObject({
			code: "PAYOUTS_OFF",
		});
		const [waiting] = (await adminListPayouts(metalOnly)).items;
		expect(waiting).toMatchObject({ canApprove: false, state: null });
		await ExchangeOrderModel.deleteMany({});

		const order = await approved();
		expect(await claimPayout(metalOnly, new Date(), true)).toBeNull();
		await claim();
		expect(await payoutReady(order.id, metalOnly)).toEqual({ ready: false });
		expect(await payoutReady(order.id, botConfig)).toEqual({ ready: true });
	});

	test("a claim names the exact copies and no metal", async () => {
		const order = await approved();
		const payout = await claim();
		expect(payout).toMatchObject({
			items: GUNS.map((assetId) => ({ assetId, name: "Scattergun" })),
			orderId: order.id,
			refined: 0,
			steamId: order.steamId,
		});
		expect(botPayoutOrderSchema.safeParse(payout).success).toBe(true);
		expect(await claim()).toBeNull();
		expect(await listOpenPayouts(false)).toEqual([]);
		expect(await listOpenPayouts(true)).toMatchObject([
			{ items: [{ assetId: "101" }, { assetId: "102" }], state: "sending" },
		]);
	});

	test("held copies are named until the order is closed", async () => {
		const order = await sent();
		expect((await reservedAssetIds()).sort()).toEqual(GUNS);
		await settlePayout({
			orderId: order.id,
			reason: "DECLINED",
			result: "failed",
			tradeOfferId: OFFER,
		});
		expect(await reservedAssetIds()).toEqual([]);
	});

	test("the requirements are checked again at the claim and before the offer", async () => {
		const closed = { $set: { minLevel: 50 } };
		const settings = { key: WITHDRAWAL_SETTINGS_KEY };
		const order = await approved();
		await claim();
		expect(await payoutReady(order.id, botConfig)).toEqual({ ready: true });
		try {
			await WithdrawalSettingsModel.updateOne(settings, closed);
			expect(await payoutReady(order.id, botConfig)).toEqual({ ready: false });
			await ExchangeOrderModel.updateOne(
				{ _id: order.id },
				{ $set: { "payout.state": "approved" } }
			);
			expect(await claim()).toBeNull();
			expect((await stored(order))?.payout).toMatchObject({
				reason: "REQUIREMENTS",
				state: "review",
			});
		} finally {
			await openWithdrawals();
		}
	});

	test("a trade ban or a reputation below the minimum stops it at both checks", async () => {
		await WithdrawalSettingsModel.updateOne(
			{ key: WITHDRAWAL_SETTINGS_KEY },
			{ $set: { minReputation: 0 } }
		);
		const changes = [
			(o: Order) => giveTestTradeBan(o.userId, o.steamId),
			(o: Order) => rateTestPlayer(o.userId, 1, "negative"),
		];
		try {
			for (const change of changes) {
				// biome-ignore lint/performance/noAwaitInLoops: one order holds the copies at a time
				const order = await approved();
				expect((await claim())?.orderId).toBe(order.id);
				expect(await payoutReady(order.id, botConfig)).toEqual({ ready: true });
				await change(order);
				expect(await payoutReady(order.id, botConfig)).toEqual({
					ready: false,
				});
				await ExchangeOrderModel.updateOne(
					{ _id: order.id },
					{ $set: { "payout.state": "approved" } }
				);
				expect(await claim()).toBeNull();
				expect((await stored(order))?.payout).toMatchObject({
					reason: "REQUIREMENTS",
					state: "review",
				});
				await ExchangeOrderModel.deleteMany({});
			}
		} finally {
			await openWithdrawals();
		}
	});

	test("an order over what the bot may send goes to staff", async () => {
		const order = await approved();
		const small = {
			...botConfig,
			payouts: { ...botConfig.payouts, maxRefined: 3 },
		};
		expect(await claimPayout(small, new Date(), true)).toBeNull();
		expect((await stored(order))?.payout).toMatchObject({
			reason: "PAYOUT_TOO_LARGE",
			state: "review",
		});
	});
});

describe("the offer", () => {
	test("must hold exactly the copies of the order", async () => {
		const order = await approved();
		await claim();
		const wrong = [
			["101"],
			["101", "999"],
			["101", "101"],
			["101", "102", "3"],
		];
		for (const assetIds of wrong) {
			// biome-ignore lint/performance/noAwaitInLoops: one order, one offer at a time
			await expect(send(order, assetIds)).rejects.toMatchObject({
				code: "PAYOUT_MISMATCH",
			});
		}
		await send(order, [...GUNS].reverse());
		expect((await stored(order))?.payout?.state).toBe("sent");
	});

	test("the player reads each step, and the link only once Steam shows it", async () => {
		const order = await approved();
		const held = { offerId: null, step: "held" };
		expect(await deliveryOf(order)).toMatchObject(held);
		await claim();
		await send(order);
		expect(await deliveryOf(order)).toMatchObject(held);
		await recordPayoutActive({ orderId: order.id, tradeOfferId: OFFER });
		expect(await deliveryOf(order)).toMatchObject({
			offerId: OFFER,
			step: "sent",
		});
		const told = await NotificationModel.findOne({
			type: "exchange.offer",
		}).lean();
		expect(told).toMatchObject({ title: "Your items are ready" });
		// The page with the button to the offer; a Steam address opens nothing.
		expect(linkFor(told ?? {})).toBe("/orders");

		await settlePayout({
			orderId: order.id,
			result: "delivered",
			tradeId: "99",
			tradeOfferId: OFFER,
			tradeStatus: 3,
		});
		expect(await deliveryOf(order)).toMatchObject({ step: "accepted" });
		expect(await gemsOf(order)).toBe(0);
	});

	test("a declined offer gives the gems back once and frees the copies", async () => {
		const order = await sent();
		const metal = await StockModel.findOne({ type: "refined" }).lean();
		expect((await readOrder(order))?.handledAt).toBeNull();
		const failed = {
			orderId: order.id,
			reason: "DECLINED",
			result: "failed",
			tradeOfferId: OFFER,
		} as const;
		await settlePayout(failed);
		expect(await settlePayout(failed)).toMatchObject({ duplicate: true });
		expect(await gemsOf(order)).toBe(GEMS);
		expect(await deliveryOf(order)).toMatchObject({
			reason: "The trade offer was declined or ran out.",
			step: "returned",
		});
		// The withdraw page counts from here how long it shows the end.
		expect((await readOrder(order))?.handledAt).toBe(
			(await stored(order))?.handledAt?.toISOString() as string
		);
		expect((await withdrawStock(botConfig)).items[0]?.available).toBe(2);
		const after = await StockModel.findOne({ type: "refined" }).lean();
		expect(after?.quantity).toBe(metal?.quantity as number);
	});
});

describe("when the bot cannot send it", () => {
	test("an item that is gone waits for staff, still held and not refunded", async () => {
		const order = await approved();
		await claim();
		expect(
			await releasePayout({ orderId: order.id, reason: "ITEMS_GONE" })
		).toEqual({ state: "review" });
		expect(await gemsOf(order)).toBe(0);
		expect(await deliveryOf(order)).toMatchObject({ step: "checking" });
		expect((await withdrawStock(botConfig)).items).toEqual([]);
		// An offer the bot did not report could be why it is gone.
		await expect(
			processOrders("refund", { orderId: order.id }, staff)
		).rejects.toMatchObject({ code: "STEAM_CHECK_REQUIRED", status: 409 });
		expect(await gemsOf(order)).toBe(0);
		await processOrders(
			"refund",
			{ checkedOnSteam: true, orderId: order.id },
			staff
		);
		expect(await gemsOf(order)).toBe(GEMS);
		// Staff found no offer, so none was declined.
		expect(await deliveryOf(order)).toMatchObject({
			reason: "Staff gave it back.",
			step: "returned",
		});
	});

	test("a trade hold on the player's account gives the gems back", async () => {
		const order = await approved();
		await claim();
		expect(
			await releasePayout({ orderId: order.id, reason: "ESCROW" })
		).toEqual({ state: "returned" });
		expect(await gemsOf(order)).toBe(GEMS);
	});

	test("offers left behind carry the items, only for a bot that knows them", async () => {
		const order = await approved();
		await claim();
		await releasePayout({
			offerIds: [OFFER],
			orderId: order.id,
			reason: "OFFER_MISMATCH",
		});
		expect(await listLeftoverOffers(new Date(), false)).toEqual([]);
		expect(await listLeftoverOffers(new Date(), true)).toMatchObject([
			{ items: [{ assetId: "101" }, { assetId: "102" }], tradeOfferId: OFFER },
		]);
	});
});

test("staff see the items in their list", async () => {
	const order = await approved();
	const { items } = await adminListPayouts(botConfig);
	expect(items[0]).toMatchObject({
		id: order.id,
		items: [
			{ assetId: "101", name: "Scattergun" },
			{ assetId: "102", name: "Scattergun" },
		],
		refined: 4,
	});
});
