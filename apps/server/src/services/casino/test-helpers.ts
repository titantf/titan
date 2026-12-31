// Shared setup for the casino + coinflip test files: the process's shared
// test database (src/testing/db.ts) on the local replica set (transactions
// need one).
import { afterAll, beforeAll } from "bun:test";

import {
	ActivityModel,
	BankItemModel,
	BulkJobModel,
	CasinoCounterModel,
	CasinoSoloRoundModel,
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	CasinoTableStackModel,
	CoinflipCounterModel,
	CoinflipItemModel,
	CoinflipModel,
	FoundEntryModel,
	GameServerModel,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	GlobalLineModel,
	IdempotencyRecordModel,
	InventoryItemModel,
	ItemHistoryModel,
	JackpotItemModel,
	JackpotModel,
	LedgerEntryModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
	RconCommandModel,
	RhythmRoundModel,
	SafeAttemptModel,
	SafeModel,
	StoreItemModel,
	UserModel,
	VoteBetModel,
	VoteBetPoolModel,
	VoteModel,
	VoteOptionModel,
	VoteQuizModel,
	VoteResultModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { clearCache } from "../stats/cache";

const { ObjectId } = mongoose.Types;
export type Oid = mongoose.Types.ObjectId;

const MODELS = [
	ActivityModel,
	BankItemModel,
	BulkJobModel,
	CasinoCounterModel,
	CasinoSoloRoundModel,
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	CasinoTableStackModel,
	CoinflipCounterModel,
	CoinflipItemModel,
	CoinflipModel,
	FoundEntryModel,
	GameServerModel,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	GlobalLineModel,
	IdempotencyRecordModel,
	InventoryItemModel,
	ItemHistoryModel,
	JackpotItemModel,
	JackpotModel,
	LedgerEntryModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	RconCommandModel,
	RhythmRoundModel,
	SafeAttemptModel,
	SafeModel,
	StoreItemModel,
	VoteBetModel,
	VoteBetPoolModel,
	VoteModel,
	VoteOptionModel,
	VoteQuizModel,
	VoteResultModel,
];

/** The process's shared test database (or `CASINO_TEST_DATABASE_URL`). */
export const testDbUrl = (_name: string) =>
	process.env.CASINO_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

/**
 * A clean database with every index built (the unique ones are the
 * exactly-once guards under test); emptied afterwards. Reuses the app's
 * connection when a route test imported the server first.
 */
export function setupTestDb(name: string): void {
	beforeAll(async () => {
		if (mongoose.connection.readyState === 0) {
			await mongoose.connect(testDbUrl(name));
		} else {
			await mongoose.connection.asPromise();
		}
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase().catch(() => undefined);
		await mongoose.disconnect();
	}, 60_000);
}

/** Empty every collection (between tests that need a clean slate). */
export async function clearCollections(): Promise<void> {
	await Promise.all(MODELS.map((m) => m.collection.deleteMany({})));
	// In-process read caches (lobby, jackpot round, hub) must not outlive the data.
	clearCache();
}

let steamSeq = 76_561_198_000_000_000n;

export interface TestUser {
	/** String user id (service actors). */
	id: string;
	name: string;
	steamId: string;
	userId: Oid;
}

export async function makeUser(
	balances: { credits?: number; luckycoins?: number } = {},
	name?: string
): Promise<TestUser> {
	const userId = new ObjectId();
	steamSeq += 1n;
	const steamId = String(steamSeq);
	const display = name ?? `user${steamId.slice(-4)}`;
	await ProfileModel.create({ ...balances, name: display, steamId, userId });
	return { id: String(userId), name: display, steamId, userId };
}

/** Store a site role for `user` (`makeUser` alone makes a player without one). */
export const giveRole = (
	{ name, steamId, userId }: TestUser,
	role: "admin" | "mod" | "root" | "user"
) =>
	UserModel.updateOne(
		{ _id: userId },
		{
			$set: { role },
			$setOnInsert: { email: `${steamId}@steam.invalid`, name, steamId },
		},
		{ upsert: true }
	);

/**
 * Inventory items (one store item each, priced in cents) owned by `user`,
 * ready to stake; returns the inventory row ids.
 */
export async function makeStakeItems(
	user: { userId: Oid; steamId: string } | string,
	prices: number[]
): Promise<string[]> {
	const owner =
		typeof user === "string"
			? { steamId: "", userId: new ObjectId(user) }
			: user;
	const defs = await StoreItemModel.insertMany(
		prices.map((price, i) => ({
			name: `Item ${i} #FF0000`,
			price,
			quality: "Rare",
		}))
	);
	const rows = await InventoryItemModel.insertMany(
		defs.map((d) => ({
			itemId: d._id,
			steamId: owner.steamId,
			userId: owner.userId,
		}))
	);
	return rows.map((row) => String(row._id));
}

/** `user`'s inventory rows (what a stake takes and a win or return gives). */
export const inventoryOf = (userId: Oid | string) =>
	InventoryItemModel.find({ userId }).lean();

/** Held copies: `BankItem` rows a round holds right now (locked, not closed). */
export const heldRowsOf = (refId: Oid | string) =>
	BankItemModel.find({
		deleted: false,
		locked: true,
		"lockRef.refId": refId,
	}).lean();

export const profileOf = (userId: Oid | string) =>
	ProfileModel.findOne({ userId }).lean();

/** Resolve to "OK" or the thrown error's `code` (for race assertions). */
export const codeOf = (p: Promise<unknown>): Promise<string> =>
	p.then(
		() => "OK",
		(e: { code?: string }) => e.code ?? String(e)
	);
