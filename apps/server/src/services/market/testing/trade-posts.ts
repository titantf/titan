// Shared fixtures of the trade post suites (trade-posts*.test.ts): users with
// balances, catalogue items, inventory rows, a post input and an offer made
// from a post. Requires the local replica set (see ../../../testing/db.ts).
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
} from "../../../testing/db";
import { testEnvOverride } from "../../../testing/test-env";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import type { Actor } from "../common";
import type { PostInput } from "../trade-post-write";
import { sendOffer } from "../trades";

const DATABASE_URL =
	testEnvOverride("MARKET_TEST_DATABASE_URL") ?? SERVER_TEST_DB_URL;

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** Connect, reset the database once, and empty every collection before each test. */
export function setupTradePostDatabase(): void {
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
		invalidateStoreCatalog();
	});
}

let steamCounter = 76_561_198_100_000_000n;

export async function makeUser(
	name: string,
	balances: { credits?: number; gems?: number } = {}
): Promise<Actor & { steamId: string }> {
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

export const makeItem = (name = "Cool Hat", quality = "Rare") =>
	StoreItemModel.create({ name, price: 1000, quality });

export const giveItem = (actor: Actor, itemId: mongoose.Types.ObjectId) =>
	InventoryItemModel.create({
		itemId,
		steamId: actor.steamId,
		userId: actor.userId,
	});

/** A new catalogue item in the actor's inventory: `inv` is the inventory row id. */
export async function ownItem(
	actor: Actor,
	name = "Cool Hat",
	quality = "Rare"
) {
	const item = await makeItem(name, quality);
	const row = await giveItem(actor, item._id);
	return { inv: String(row._id), item: String(item._id) };
}

export const input = (over: Partial<PostInput> = {}): PostInput => ({
	allowOffers: true,
	hasCredits: 0,
	hasGems: 0,
	hasItems: [],
	notes: "",
	wants: [{ kind: "offers" }],
	...over,
});

export const balanceOf = async (actor: Actor) => {
	const p = await ProfileModel.findOne({ userId: actor.userId }).lean();
	return { credits: p?.credits ?? 0, gems: p?.gems ?? 0 };
};

/** A trade offer made from a post, as `POST /market/posts/:id/offers` sends it. */
export const offerFrom = (
	sender: Actor,
	postId: string,
	over: {
		myCredits?: number;
		theirCredits?: number;
		theirGems?: number;
		theirItems?: string[];
	} = {}
) =>
	sendOffer(sender, {
		message: "",
		myCredits: 0,
		myGems: 0,
		myItems: [],
		partner: "",
		postId,
		secret: "",
		theirCredits: 0,
		theirGems: 0,
		theirItems: [],
		...over,
	});
