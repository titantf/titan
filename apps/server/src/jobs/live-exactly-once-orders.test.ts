// Order and offer expiries the delayed job queue now runs at the exact due
// time: queue, backstop and a lock-less run together still expire each
// record once (one status change, one set of notifications).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	DelayedJobModel,
	ExchangeOrderModel,
	KeyPaymentOrderModel,
	mongoose,
	NotificationModel,
	TradeOfferModel,
} = await import("@hype/db");
await import("../services");
const { ORDER_GRACE_MS } = await import("../services/tradebot/config");
const { UNPAID_ORDER_MAX_AGE_MS } = await import(
	"../services/commerce/exchange-tf2"
);
const { expireCheckouts } = await import("./pkg-commerce");
const { expireTradeOffersJob } = await import("./pkg-market");
const { expireKeyOrders } = await import("./pkg-tradebot");
const { DUE_MARGIN_MS } = await import("./stream/arming");
const { armRecords, armRuleFor, fireTogether, queueRows } = await import(
	"./test-helpers"
);

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

beforeEach(async () => {
	await DelayedJobModel.deleteMany({});
	await ExchangeOrderModel.deleteMany({});
	await KeyPaymentOrderModel.deleteMany({});
	await NotificationModel.deleteMany({});
	await TradeOfferModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const MINUTE = 60_000;
const oid = () => new mongoose.Types.ObjectId();

describe("expire-trade-offers", () => {
	test("armed at expiresAt; expired once, both sides notified once", async () => {
		const senderId = oid();
		const partnerId = oid();
		const offer = await TradeOfferModel.create({
			expiresAt: new Date(Date.now() + 60 * MINUTE),
			partnerId,
			senderId,
			status: "pending",
		});
		const rule = armRuleFor(
			expireTradeOffersJob,
			TradeOfferModel.collection.collectionName
		);
		await armRecords(rule, [offer._id]);
		expect((await queueRows(expireTradeOffersJob.name))[0]?.runAt).toEqual(
			new Date((offer.expiresAt as Date).getTime() + DUE_MARGIN_MS)
		);
		await TradeOfferModel.updateOne(
			{ _id: offer._id },
			{ $set: { expiresAt: new Date(Date.now() - MINUTE) } }
		);
		await armRecords(rule, [offer._id]);
		await fireTogether(expireTradeOffersJob);
		expect((await TradeOfferModel.findById(offer._id).lean())?.status).toBe(
			"expired"
		);
		expect(
			await NotificationModel.countDocuments({ type: "trade.expired" })
		).toBe(2);
	});
});

describe("tradebot-expire-orders", () => {
	test("armed at expiresAt + grace; marked expired once", async () => {
		const order = await KeyPaymentOrderModel.create({
			code: "HYPE-LIVE-0001",
			expiresAt: new Date(Date.now() + 30 * MINUTE),
			keysRequired: 2,
			months: 1,
			open: true,
			status: "pending",
			steamId: "76561198000000042",
			userId: oid(),
		});
		const rule = armRuleFor(
			expireKeyOrders,
			KeyPaymentOrderModel.collection.collectionName
		);
		await armRecords(rule, [order._id]);
		expect((await queueRows(expireKeyOrders.name))[0]?.runAt).toEqual(
			new Date(order.expiresAt.getTime() + ORDER_GRACE_MS + DUE_MARGIN_MS)
		);
		await KeyPaymentOrderModel.updateOne(
			{ _id: order._id },
			{ $set: { expiresAt: new Date(Date.now() - ORDER_GRACE_MS - MINUTE) } }
		);
		await armRecords(rule, [order._id]);
		await fireTogether(expireKeyOrders);
		const doc = await KeyPaymentOrderModel.findById(order._id).lean();
		expect(doc?.status).toBe("expired");
		expect(doc?.open).toBeUndefined();
		expect(await queueRows(expireKeyOrders.name)).toHaveLength(0);
	});
});

describe("commerce-expire-checkouts", () => {
	test("armed at order date + 24 h; the unpaid order is dropped, a paid one stays", async () => {
		const userId = oid();
		const [unpaid, paid] = await ExchangeOrderModel.create([
			{
				amount: 10,
				date: new Date(),
				status: "awaiting_payment",
				type: "Buy Gems",
				userId,
			},
			{
				amount: 10,
				date: new Date(Date.now() - UNPAID_ORDER_MAX_AGE_MS - MINUTE),
				status: "pending",
				type: "Buy Gems",
				userId,
			},
		]);
		const rule = armRuleFor(
			expireCheckouts,
			ExchangeOrderModel.collection.collectionName
		);
		await armRecords(rule, [unpaid?._id, paid?._id]);
		const rows = await queueRows(expireCheckouts.name);
		const unpaidAt = unpaid?.date ?? new Date(Number.NaN);
		expect(rows).toHaveLength(1);
		expect(rows[0]?.runAt).toEqual(
			new Date(unpaidAt.getTime() + UNPAID_ORDER_MAX_AGE_MS + DUE_MARGIN_MS)
		);
		await ExchangeOrderModel.updateOne(
			{ _id: unpaid?._id },
			{
				$set: { date: new Date(Date.now() - UNPAID_ORDER_MAX_AGE_MS - MINUTE) },
			}
		);
		await armRecords(rule, [unpaid?._id]);
		await fireTogether(expireCheckouts);
		expect(await ExchangeOrderModel.exists({ _id: unpaid?._id })).toBeNull();
		expect(await ExchangeOrderModel.exists({ _id: paid?._id })).not.toBeNull();
	});
});
