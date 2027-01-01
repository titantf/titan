// What the item mails say of a copy (#1621): its Unusual effect and level, and
// nothing of the item inside a wrapped present. And what a receipt says of the
// product that was paid for.
//   cd apps/server && bun test src/services/email/triggers.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PRESENT_NAME } from "@hype/contracts/gift-wrap";
import {
	InventoryItemModel,
	mongoose,
	PaymentOrderModel,
	StoreItemModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";
import { sleep } from "bun";

import { postsDone } from "../../lib/discord-work";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { mailItem } from "./mail-item";
import { registerEmailEnqueue } from "./queue";
import { tradeOfferData } from "./templates/commerce";
import {
	emailPresent,
	emailReceipt,
	emailTradeOffer,
	settleEmailTriggers,
} from "./triggers";

const newId = () => new mongoose.Types.ObjectId();

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	registerEmailEnqueue(null);
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("items in mail", () => {
	test("a copy is named with its effect and level", () => {
		const item = { name: "Founder", quality: "Legendary", type: "Title" };
		expect(
			mailItem({
				...item,
				level: 42,
				unusual: { id: 13, name: "Burning Flames" },
			})
		).toMatchObject({
			detail: "Level 42 Title, Unusual Effect: Burning Flames",
			name: "Unusual Founder",
		});
		expect(mailItem(item)).toMatchObject({ detail: null, name: "Founder" });
	});

	test("a copy with a long description still fits in the mail", () => {
		const { detail } = mailItem({
			name: "Founder",
			quality: "Legendary",
			type: "Title",
			customText: "a long story ".repeat(20),
		});
		expect(detail?.length).toBeLessThanOrEqual(200);
		expect(detail?.endsWith("\u2026")).toBe(true);
	});

	test("a trade offer shows its copies, and a present as a present", async () => {
		const sent: Record<string, unknown>[] = [];
		registerEmailEnqueue(({ data }) => {
			sent.push(data);
			return Promise.reject(new Error("not sent in this test"));
		});
		const [senderId, partnerId, tradeId] = [newId(), newId(), newId()];
		const item = await StoreItemModel.create({
			name: "Founder",
			quality: "Legendary",
			type: "Title",
		});
		const offer = async (serial: number, extra: Record<string, unknown>) => {
			const inventoryItemId = newId();
			await InventoryItemModel.collection.insertOne({
				_id: inventoryItemId,
				itemId: item._id,
				level: 42,
				quantity: 1,
				serial,
				unusual: 13,
				userId: senderId,
				...extra,
			});
			await TradeItemModel.collection.insertOne({
				inventoryItemId,
				itemId: item._id,
				ownerId: senderId,
				serial,
				tradeId,
			});
		};
		await offer(9_200_001, {});
		await offer(9_200_002, { wrap: { at: new Date(), by: senderId } });
		await TradeOfferModel.collection.insertOne({
			_id: tradeId,
			createdAt: new Date(),
			gems: 0,
			money: 0,
			partnerGems: 0,
			partnerId,
			partnerMoney: 0,
			senderId,
		});

		emailTradeOffer(tradeId);
		await settleEmailTriggers();

		expect(sent).toHaveLength(1);
		const { offered } = tradeOfferData.parse(sent[0]);
		expect(offered).toHaveLength(2);
		expect(offered).toContainEqual(
			expect.objectContaining({
				detail: "Level 42 Title, Unusual Effect: Burning Flames",
				name: "Unusual Founder",
				serial: 9_200_001,
			})
		);
		expect(offered).toContainEqual(
			expect.objectContaining({
				detail: null,
				name: PRESENT_NAME,
				serial: null,
			})
		);
	});
});

describe("the receipt of a card payment", () => {
	test("keys and metal still wait for staff, Titan+ does not (#5946)", async () => {
		const sent: Record<string, unknown>[] = [];
		registerEmailEnqueue(({ data }) => {
			sent.push(data);
			return Promise.reject(new Error("not sent in this test"));
		});
		const userId = newId();
		const receiptOf = async (slug: string) => {
			const polarOrderId = `receipt-${slug}`;
			await PaymentOrderModel.create({
				polarOrderId,
				slug,
				status: "fulfilled",
				userId,
			});
			emailReceipt({
				amountCents: 250,
				currency: "usd",
				paidAt: new Date(),
				polarOrderId,
				productName: slug,
				userId,
			});
			await settleEmailTriggers();
			return sent.at(-1);
		};
		expect(await receiptOf("exchange")).toMatchObject({
			orderId: "receipt-exchange",
			waitsForStaff: true,
		});
		expect(await receiptOf("titan-plus")).toMatchObject({
			orderId: "receipt-titan-plus",
			waitsForStaff: false,
		});
	});
});

test("a shutdown waits for a mail that is not in the outbox yet (#6677)", async () => {
	const steps: string[] = [];
	const reached = Promise.withResolvers<void>();
	const write = Promise.withResolvers<void>();
	registerEmailEnqueue(async () => {
		reached.resolve();
		await write.promise;
		steps.push("mail");
		throw new Error("not sent in this test");
	});
	emailPresent({
		fromUserId: newId(),
		noticeId: newId(),
		toUserId: newId(),
	});
	await reached.promise;
	// What index.ts waits for before it closes the database.
	const done = postsDone().then(() => steps.push("shutdown"));
	await sleep(50);
	expect(steps).toEqual([]);
	write.resolve();
	await done;
	expect(steps).toEqual(["mail", "shutdown"]);
});
