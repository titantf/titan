// Gifts to the bot: what counts as one, and that a failed attempt to pay an
// order (wrong code, expired order, other amount) is never taken as one.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { BotOfferItem } from "@hype/contracts/bot-exchange";
import {
	ExchangeOrderModel,
	KeyPaymentOrderModel,
	KeyTradeOfferModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StockModel,
	TradeBotDonationModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { ownTradeUrl } from "../../testing/trade-url";
import { claimOrder, recordDecline } from "./bot-orders";
import { type TradebotConfig, tradebotConfigFromEnv } from "./config";
import {
	adminListDonations,
	completeDonation,
	decideDonation,
	listDonations,
	listPendingDonations,
	releaseDonation,
} from "./donations";
import { cancelOrder, createOrder } from "./orders";
import { listPaymentsToVerify } from "./payments-verify";
import { recordTradeVerification } from "./refunds";

const config: TradebotConfig = {
	...tradebotConfigFromEnv({}),
	botSteamId: "76561198000000001",
	enabled: true,
	heartbeatMaxAgeMs: null,
};

let seq = 0;
const nextId = () => {
	seq += 1;
	return String(6_000_000_000 + seq);
};
const nextSteamId = () =>
	String(76_561_198_300_000_000n + (BigInt(nextId()) % 1_000_000n));

const items = (
	count: number,
	kind: BotOfferItem["kind"] = "refined",
	name = "Refined Metal"
): BotOfferItem[] =>
	Array.from({ length: count }, () => ({ assetId: nextId(), kind, name }));

async function makeUser() {
	const userId = new mongoose.Types.ObjectId();
	const steamId = nextSteamId();
	await ProfileModel.create({
		name: `donor${steamId}`,
		steamId,
		tradeUrl: ownTradeUrl(steamId),
		userId,
	});
	return { steamId, userId };
}

const offer = (partner: string, given = items(3), message = "") => ({
	items: given,
	message,
	partner,
	tradeOfferId: nextId(),
});

const complete = (tradeOfferId: string) =>
	completeDonation({
		receivedAt: new Date(),
		tradeId: `9${tradeOfferId}`,
		tradeOfferId,
	});

const refined = (amount: number) =>
	({ amount, give: "refined", want: "gems" }) as const;

beforeAll(async () => {
	await mongoose.connect(process.env.TRADEBOT_TEST_DB ?? SERVER_TEST_DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ExchangeOrderModel,
			KeyPaymentOrderModel,
			KeyTradeOfferModel,
			ProfileModel,
			TradeBotDonationModel,
		].map((m) => m.init())
	);
	await StockModel.create([
		{ priceCents: 169, quantity: 10, type: "key" },
		{ priceCents: 4, quantity: 100, type: "refined" },
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("a gift", () => {
	test("is recorded once with its items and value, and pays nothing", async () => {
		const user = await makeUser();
		const given = [
			...items(2, "keys", "Mann Co. Supply Crate Key"),
			...items(3),
			...items(1, "other", "Team Captain"),
		];
		const input = offer(user.steamId, given, "for the servers");
		expect(await decideDonation(input)).toEqual({ action: "accept" });
		// Not in the list before the trade is complete, but on its way.
		expect(await listDonations(String(user.userId))).toMatchObject({
			items: [],
			latest: { id: input.tradeOfferId, message: null, state: "accepting" },
		});

		const results = await Promise.all(
			Array.from({ length: 5 }, () => complete(input.tradeOfferId))
		);
		expect(results.filter((r) => !r.duplicate)).toHaveLength(1);
		expect(await decideDonation(input)).toEqual({ action: "done" });

		const mine = await listDonations(String(user.userId));
		expect(mine).toMatchObject({
			latest: { id: input.tradeOfferId, state: "received" },
			total: 1,
			valueCents: 350,
		});
		expect(mine.items[0]).toMatchObject({
			id: input.tradeOfferId,
			items: [
				{ count: 2, name: "Mann Co. Supply Crate Key" },
				{ count: 3, name: "Refined Metal" },
				{ count: 1, name: "Team Captain" },
			],
			reversed: false,
			unpricedItems: 1,
			valueCents: 350,
		});
		expect(await LedgerEntryModel.countDocuments({ userId: user.userId })).toBe(
			0
		);
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.donation",
			})
		).toBe(1);
	});

	test("from someone without an account is theirs after they sign up", async () => {
		const steamId = nextSteamId();
		const input = offer(steamId);
		expect((await decideDonation(input)).action).toBe("accept");
		await complete(input.tradeOfferId);
		const userId = new mongoose.Types.ObjectId();
		await ProfileModel.create({ name: "late", steamId, userId });
		expect((await listDonations(String(userId))).total).toBe(1);
		const all = await adminListDonations({});
		expect(all.items.find((d) => d.id === input.tradeOfferId)).toMatchObject({
			name: "late",
			steamId,
			userId: String(userId),
		});
	});

	test("decided eight times at once → one row, the same answer", async () => {
		const user = await makeUser();
		const input = offer(user.steamId);
		const answers = await Promise.all(
			Array.from({ length: 8 }, () => decideDonation(input))
		);
		expect(answers.every((a) => a.action === "accept")).toBe(true);
		expect(
			await TradeBotDonationModel.countDocuments({ _id: input.tradeOfferId })
		).toBe(1);
	});

	test("that the bot accepted before it stopped is still waiting after a restart", async () => {
		const user = await makeUser();
		const input = offer(user.steamId);
		await decideDonation(input);
		const waiting = await listPendingDonations();
		expect(waiting.map((d) => d.tradeOfferId)).toContain(input.tradeOfferId);
		await complete(input.tradeOfferId);
		const after = await listPendingDonations();
		expect(after.map((d) => d.tradeOfferId)).not.toContain(input.tradeOfferId);
	});

	test("whose trade failed is dropped and cannot be completed", async () => {
		const user = await makeUser();
		const input = offer(user.steamId);
		await decideDonation(input);
		expect(
			await releaseDonation({
				reason: "STEAM_FAILED",
				tradeOfferId: input.tradeOfferId,
			})
		).toEqual({ released: true });
		await expect(complete(input.tradeOfferId)).rejects.toMatchObject({
			code: "DONATION_RELEASED",
		});
		expect(await decideDonation(input)).toEqual({
			action: "decline",
			reason: "STEAM_FAILED",
		});
		expect((await listDonations(String(user.userId))).total).toBe(0);
	});

	test.each([
		["trade status", { offerState: 3, tradeStatus: 7 }],
		["offer state", { offerState: 8, tradeStatus: 3 }],
	])("that Steam reverses no longer counts (%s)", async (_label, state) => {
		const user = await makeUser();
		const input = offer(user.steamId);
		await decideDonation(input);
		await complete(input.tradeOfferId);
		const tomorrow = new Date(Date.now() + 2 * 86_400_000);
		expect(await listPaymentsToVerify(tomorrow)).toContainEqual(
			expect.objectContaining({
				orderId: null,
				tradeOfferId: input.tradeOfferId,
			})
		);
		const report = { ...state, tradeOfferId: input.tradeOfferId };
		expect(await recordTradeVerification(report)).toEqual({ reversed: true });
		await recordTradeVerification(report);
		const mine = await listDonations(String(user.userId));
		expect(mine).toMatchObject({ total: 0, valueCents: 0 });
		expect(mine.items[0]?.reversed).toBe(true);
		expect(
			await NotificationModel.countDocuments({
				recipientId: user.userId,
				type: "tradebot.donation_reversed",
			})
		).toBe(1);
	});
});

describe("the newest gift offer", () => {
	const latest = async (userId: unknown, now?: Date) =>
		(await listDonations(String(userId), 20, now)).latest;

	test("says why the bot did not take it, for one hour", async () => {
		const user = await makeUser();
		expect(await latest(user.userId)).toBeNull();
		const tradeOfferId = nextId();
		await recordDecline({
			partner: user.steamId,
			reason: "NOT_TRADABLE",
			tradeOfferId,
		});
		expect(await latest(user.userId)).toMatchObject({
			id: tradeOfferId,
			message: "One or more items in the offer are not tradable.",
			state: "refused",
		});
		const later = new Date(Date.now() + 61 * 60_000);
		expect(await latest(user.userId, later)).toBeNull();
	});

	test("never shows an offer for an order", async () => {
		const user = await makeUser();
		await KeyTradeOfferModel.create({
			orderId: new mongoose.Types.ObjectId(),
			partnerSteamId: user.steamId,
			reason: "WRONG_COUNT",
			state: "declined",
			tradeOfferId: nextId(),
		});
		expect(await latest(user.userId)).toBeNull();
	});
});

describe("a failed payment is never a gift", () => {
	test.each([
		["no code, the right items", 5, "", "MISSING_CODE"],
		["no code, another amount", 4, "", "WRONG_COUNT"],
		["a wrong code, another amount", 4, "TITAN-2222-2222", "WRONG_COUNT"],
	])("open order, %s", async (_label, count, message, reason) => {
		const user = await makeUser();
		await createOrder(user.userId, refined(5), config);
		const input = offer(user.steamId, items(count), message);
		expect(await decideDonation(input)).toEqual({ action: "decline", reason });
		expect(
			await TradeBotDonationModel.countDocuments({ steamId: user.steamId })
		).toBe(0);
	});

	test.each([
		"TITAN-2222-2222",
		"HYPE-2222-2222",
		"titan-22O2-2222",
		"K7Q2-M9XA",
	])("no order, the message says %s", async (message) => {
		const user = await makeUser();
		expect(
			await decideDonation(offer(user.steamId, items(3), message))
		).toEqual({ action: "decline", reason: "ORDER_NOT_FOUND" });
	});

	test("a second offer while the first one is being traded", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, refined(5), config);
		await claimOrder({
			orderId: order.id,
			partner: user.steamId,
			tradeOfferId: nextId(),
		});
		expect(await decideDonation(offer(user.steamId, items(5)))).toEqual({
			action: "decline",
			reason: "ORDER_NOT_PENDING",
		});
	});

	test("just after the order expired or was cancelled; an hour later it is", async () => {
		const expired = await makeUser();
		await createOrder(expired.userId, refined(5), config);
		const late = new Date(Date.now() + config.orderTtlMs + 3 * 60_000);
		expect(
			await decideDonation(offer(expired.steamId, items(5)), late)
		).toEqual({ action: "decline", reason: "ORDER_EXPIRED" });

		const cancelled = await makeUser();
		const { order } = await createOrder(cancelled.userId, refined(5), config);
		await cancelOrder(cancelled.userId, order.id, config);
		expect(await decideDonation(offer(cancelled.steamId, items(5)))).toEqual({
			action: "decline",
			reason: "ORDER_CANCELLED",
		});
		const nextDay = new Date(Date.now() + 86_400_000);
		expect(
			await decideDonation(offer(cancelled.steamId, items(5)), nextDay)
		).toEqual({ action: "accept" });
	});

	test.each([
		["cancelled", "ORDER_CANCELLED"],
		["expired", "ORDER_EXPIRED"],
		["failed", "ADMIN_FAILED"],
	])(
		"made while an order was open that is %s when the bot comes back days later",
		async (status, reason) => {
			const user = await makeUser();
			const { order } = await createOrder(user.userId, refined(5), config);
			const sentAt = new Date();
			await KeyPaymentOrderModel.updateOne(
				{ _id: order.id },
				{ $set: { status }, $unset: { open: "" } }
			);
			const back = new Date(Date.now() + 2 * 86_400_000);
			expect(
				await decideDonation({ ...offer(user.steamId, items(5)), sentAt }, back)
			).toEqual({ action: "decline", reason });
			// Made long after the order ended: a gift.
			expect(
				await decideDonation(
					{ ...offer(user.steamId, items(5)), sentAt: back },
					back
				)
			).toEqual({ action: "accept" });
		}
	);

	test("while a metal order from before the bot still waits", async () => {
		const user = await makeUser();
		await ExchangeOrderModel.create({
			amount: 4500,
			metalRefined: 5,
			status: "awaiting_trade",
			steamId: user.steamId,
			type: "Buy Gems",
			userId: user.userId,
		});
		expect(await decideDonation(offer(user.steamId, items(5)))).toEqual({
			action: "decline",
			reason: "MANUAL_ORDER",
		});
	});

	test("an offer that already pays an order", async () => {
		const user = await makeUser();
		const { order } = await createOrder(user.userId, refined(5), config);
		const input = offer(user.steamId, items(5));
		await claimOrder({
			orderId: order.id,
			partner: user.steamId,
			tradeOfferId: input.tradeOfferId,
		});
		await expect(decideDonation(input)).rejects.toMatchObject({
			code: "OFFER_ALREADY_PROCESSED",
		});
	});
});
