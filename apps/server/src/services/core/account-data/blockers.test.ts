// What holds up an account deletion (./blockers.ts): what a player still has in
// workshop contracts, the lottery and an event would be lost with the account
// (#2882), a Titan+ subscription would go on charging their card, and nobody
// could pay out or give back an open order at the Bank (#6529).
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	ChallengeSetModel,
	ExchangeOrderModel,
	KEY_PAYMENT_ORDER_STATUSES,
	KeyPaymentOrderModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
	PlayerContractModel,
	PlusSubscriptionModel,
	UserModel,
} = await import("@hype/db");
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const { blockersOf, requestDeletion, runDueDeletions } = await import(
	"./requests"
);

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("contracts, the lottery and event rewards must be over first", async () => {
	const user = await createProfileUser(
		{ auth },
		{ name: "deleter", role: "user", steamId: "76561198630000001" }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	const id = () => new mongoose.Types.ObjectId();
	const over = new Date();
	for (const settledAt of [null, over]) {
		// biome-ignore lint/performance/noAwaitInLoops: two rows
		await PlayerContractModel.collection.insertOne({
			authorId: userId,
			contractId: id(),
			settledAt,
		});
	}
	for (const rewardsReturnedAt of [null, over]) {
		// biome-ignore lint/performance/noAwaitInLoops: two rows
		await ChallengeSetModel.collection.insertOne({
			name: `Event ${rewardsReturnedAt}`,
			rewardsFrom: userId,
			rewardsReturnedAt,
		});
	}
	const drawn = id();
	const open = id();
	await LotteryModel.collection.insertMany([
		{ _id: drawn, number: 1, status: "drawn" },
		{ _id: open, number: 2, status: "open" },
	]);
	await LotteryTicketModel.collection.insertMany([
		{ lotteryId: drawn, ticket: 1, userId },
		{ lotteryId: open, ticket: 1, userId },
		{ lotteryId: open, ticket: 2, userId },
	]);
	// The house's cut of a coinflip is not the player's.
	await LotteryItemModel.collection.insertMany([
		{ bankItemId: id(), lotteryId: open, source: "contribution", userId },
		{ bankItemId: id(), lotteryId: open, source: "coinflip", userId },
	]);
	expect(await blockersOf(user.id)).toEqual([
		{ code: "player-contracts", count: 1 },
		{ code: "lottery", count: 3 },
		{ code: "event-rewards", count: 1 },
	]);
});

test("a Titan+ subscription that can charge again must be cancelled first", async () => {
	const user = await createProfileUser(
		{ auth },
		{ name: "payer", role: "user", steamId: "76561198630000002" }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	const subscriptions = (
		rows: {
			cancelAtPeriodEnd?: boolean;
			revokedAt?: Date;
			status: string;
		}[]
	) =>
		PlusSubscriptionModel.collection.insertMany(
			rows.map((row) => ({
				polarSubscriptionId: `sub-${new mongoose.Types.ObjectId()}`,
				userId,
				...row,
			}))
		);

	await subscriptions([
		{ cancelAtPeriodEnd: true, status: "active" },
		{ cancelAtPeriodEnd: true, status: "past_due" },
		{ revokedAt: new Date(), status: "past_due" },
		{ status: "canceled" },
	]);
	expect(await blockersOf(user.id)).toEqual([]);

	// The provider tries a refused payment again.
	await subscriptions([
		{ status: "active" },
		{ status: "past_due" },
		{ status: "unpaid" },
	]);
	expect(await blockersOf(user.id)).toEqual([{ code: "titan-plus", count: 3 }]);
});

test("open orders at the Bank and with the trade bot must be over first", async () => {
	const user = await createProfileUser(
		{ auth },
		{ name: "trader", role: "user", steamId: "76561198630000003" }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	const order = (status: string, type: string) => ({ status, type, userId });
	await ExchangeOrderModel.collection.insertMany([
		order("pending", "Withdraw Gems"),
		order("awaiting_trade", "Buy Gems"),
		order("awaiting_payment", "Buy Keys"),
		order("delivered", "Withdraw Gems"),
		order("cancelled", "Withdraw Gems"),
		order("failed", "Withdraw Gems"),
	]);
	// One row of each status; "accepted" is a late payment, without `open`.
	await KeyPaymentOrderModel.collection.insertMany(
		KEY_PAYMENT_ORDER_STATUSES.map((status) => ({
			code: `TITAN-TEST-${status}`,
			status,
			steamId: user.steamId,
			userId,
			...(status === "pending" ? { open: true } : {}),
		}))
	);
	expect(await blockersOf(user.id)).toEqual([
		{ code: "exchange-orders", count: 3 },
		{ code: "key-orders", count: 3 },
	]);
});

test("a withdrawal placed while the deletion waits puts it off until it is over", async () => {
	const user = await createProfileUser(
		{ auth },
		{ name: "withdrawer", role: "user", steamId: "76561198630000004" }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	const requestedAt = new Date();
	await requestDeletion(
		{ steamId: user.steamId, userId: user.id },
		requestedAt
	);
	const runOnDay = (day: number) =>
		runDueDeletions({
			alert: () => Promise.resolve(),
			log: () => undefined,
			now: new Date(requestedAt.getTime() + day * 86_400_000),
			secret: "test-deletion-record-secret-0123456789",
		});
	await ExchangeOrderModel.collection.insertOne({
		status: "pending",
		type: "Withdraw Gems",
		userId,
	});
	expect(await runOnDay(15)).toMatchObject({ done: 0, held: 1 });
	expect(await UserModel.exists({ _id: userId })).not.toBeNull();

	await ExchangeOrderModel.updateOne(
		{ userId },
		{ $set: { status: "delivered" } }
	);
	expect(await runOnDay(30)).toMatchObject({ done: 1, held: 0 });
	expect(await UserModel.exists({ _id: userId })).toBeNull();
});
