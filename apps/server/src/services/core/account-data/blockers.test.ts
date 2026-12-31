// What holds up an account deletion (./blockers.ts): what a player still has in
// workshop contracts, the lottery and an event would be lost with the account
// (#2882), and a Titan+ subscription would go on charging their card.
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
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
	PlayerContractModel,
	PlusSubscriptionModel,
} = await import("@hype/db");
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const { blockersOf } = await import("./requests");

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
