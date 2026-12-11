// Shared fixtures of the market tests: store items and the inventory rows
// that hold them (also used by routes/market), plus, for the service
// suites (listings, mysteryboxes, trades), traders with balances, an offer
// input builder and the database lifecycle.
import { afterAll, beforeAll, beforeEach } from "bun:test";
import {
	createDb,
	InventoryItemModel,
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
import type { Actor, Id } from "./common";
import { MarketError } from "./common";
import type { SendOfferInput } from "./trades";

/* --------------------------- items (shared) ------------------------------ */

/** Who an inventory row belongs to (`steamId` left out when absent). */
export interface ItemOwner {
	steamId?: string | null;
	userId: Id;
}

/** A Rare store item at `price` cents (0: no shop price). */
export const makeItem = (price = 1000, name = "#ff0000Cool Hat") =>
	StoreItemModel.create({ name, price, quality: "Rare" });

/** One inventory row of `itemId` owned by `owner`. */
export const giveItem = ({ steamId, userId }: ItemOwner, itemId: Id) =>
	InventoryItemModel.create({ itemId, steamId, userId });

/**
 * `count` inventory rows of `itemId` owned by `owner`, to put into a mystery
 * box; returns their ids.
 */
export async function giveStakeItems(
	{ steamId, userId }: ItemOwner,
	itemId: Id,
	count: number
): Promise<string[]> {
	const rows = await InventoryItemModel.insertMany(
		Array.from({ length: count }, () => ({
			itemId,
			quantity: 1,
			steamId,
			userId,
		}))
	);
	return rows.map((row) => String(row._id));
}

/* ------------------------- service suites only --------------------------- */

const DATABASE_URL =
	testEnvOverride("MARKET_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL;

/**
 * Connects to the test database for the file and empties every collection
 * before each test (register at the top level of a service suite).
 */
export function setupMarketDatabase(): void {
	beforeAll(async () => {
		await createDb({ DATABASE_URL, NODE_ENV: "test" });
		await resetTestDatabase();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
	beforeEach(async () => {
		// Through the driver: an append-only model (store item changes) refuses
		// a Mongoose deleteMany, and a test database is emptied all the same.
		await Promise.all(
			// Through the driver: the append-only item_changes model refuses a
			// Mongoose deleteMany.
			Object.values(mongoose.models).map((m) => m.collection.deleteMany({}))
		);
	});
}

let steamCounter = 76_561_198_000_000_000n;

/** A market actor: a profile (no auth user) with the given balances. */
export async function makeTrader(
	name: string,
	balances: { credits?: number; gems?: number } = {}
): Promise<Actor> {
	const userId = new mongoose.Types.ObjectId();
	steamCounter += 1n;
	const steamId = String(steamCounter);
	await ProfileModel.create({
		credits: balances.credits ?? 0,
		gems: balances.gems ?? 0,
		name,
		steamId,
		userId,
	});
	return { name, steamId, userId };
}

export async function balanceOf(actor: Actor) {
	const p = await ProfileModel.findOne({ userId: actor.userId }).lean();
	return { credits: p?.credits ?? 0, gems: p?.gems ?? 0 };
}

/** A trade offer to `partner` with nothing on either side unless overridden. */
export const offerInput = (
	partner: Actor,
	secret: string,
	over: Partial<SendOfferInput> = {}
): SendOfferInput => ({
	message: "",
	myCredits: 0,
	myGems: 0,
	myItems: [],
	partner: String(partner.userId),
	secret,
	theirCredits: 0,
	theirGems: 0,
	theirItems: [],
	...over,
});

/** The domain code of a rejected market call. */
export const codeOf = (error: unknown) =>
	error instanceof MarketError ? error.code : (error as { code?: string }).code;
