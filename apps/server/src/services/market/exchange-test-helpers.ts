// Shared setup of the Marketplace service suites (sales, buy orders, item
// trades): players with balances, catalogue items, inventory copies, and the
// two conservation sums. Requires the local replica set, like the other
// market service suites.
import { afterAll, beforeAll, beforeEach } from "bun:test";
import {
	createDb,
	InventoryItemModel,
	MarketBuyOrderModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { testEnvOverride } from "../../testing/test-env";
import { clearCache } from "../stats/cache";
import type { Actor } from "./common";

const DATABASE_URL =
	testEnvOverride("MARKET_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL;

/** Connect, reset, and empty every collection (and the read cache) before each test. */
export function setupMarketDb(): void {
	beforeAll(async () => {
		await createDb({ DATABASE_URL, NODE_ENV: "test" });
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
	beforeEach(async () => {
		await Promise.all(
			// Through the driver: the append-only item_changes model refuses a
			// Mongoose deleteMany.
			Object.values(mongoose.models).map((m) => m.collection.deleteMany({}))
		);
		clearCache();
	});
}

let steamCounter = 76_561_198_100_000_000n;

export async function makeUser(name: string, credits = 0): Promise<Actor> {
	const userId = new mongoose.Types.ObjectId();
	steamCounter += 1n;
	const steamId = String(steamCounter);
	await ProfileModel.create({ credits, name, steamId, userId });
	return { name, steamId, userId };
}

export const makeItem = (price = 1000, extra: Record<string, unknown> = {}) =>
	StoreItemModel.create({
		name: `Hat ${new mongoose.Types.ObjectId().toString().slice(-6)}`,
		price,
		quality: "Rare",
		...extra,
	});

export const giveItem = (
	actor: Actor,
	itemId: mongoose.Types.ObjectId,
	extra: Record<string, unknown> = {}
) =>
	InventoryItemModel.create({
		itemId,
		steamId: actor.steamId,
		userId: actor.userId,
		...extra,
	});

export async function creditsOf(actor: Actor): Promise<number> {
	const p = await ProfileModel.findOne({ userId: actor.userId }).lean();
	return p?.credits ?? 0;
}

export const copiesOf = (actor: Actor, itemId: mongoose.Types.ObjectId) =>
	InventoryItemModel.countDocuments({ itemId, userId: actor.userId });

/** Credits of every player plus what every open buy order holds. */
export async function creditsEverywhere(): Promise<number> {
	const [profiles, orders] = await Promise.all([
		ProfileModel.find({}, { credits: 1 }).lean(),
		MarketBuyOrderModel.find(
			{ status: "open" },
			{ price: 1, remaining: 1 }
		).lean(),
	]);
	return (
		profiles.reduce((sum, p) => sum + (p.credits ?? 0), 0) +
		orders.reduce((sum, o) => sum + o.price * o.remaining, 0)
	);
}

/** Copies of one catalogue item: in every inventory plus held by active listings. */
export async function copiesEverywhere(
	itemId: mongoose.Types.ObjectId
): Promise<number> {
	const [owned, listed] = await Promise.all([
		InventoryItemModel.countDocuments({ itemId }),
		MarketListingModel.countDocuments({ itemId, status: "active" }),
	]);
	return owned + listed;
}

export const codeOf = (error: unknown) =>
	(error as { code?: string } | null)?.code;

/** Codes of the rejected results of `Promise.allSettled`. */
export const rejectedCodes = (results: PromiseSettledResult<unknown>[]) =>
	results.flatMap((r) => (r.status === "rejected" ? [codeOf(r.reason)] : []));

export const fulfilled = <T>(results: PromiseSettledResult<T>[]): T[] =>
	results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
