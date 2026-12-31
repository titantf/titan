// The market the Marketplace list's HTTP tests look at (browse.routes.test.ts,
// pulse.routes.test.ts): four items with listings of both kinds, sales, buy
// orders and three players. Both routes only read, so the fixture is written
// with the models. Import it first: it points the app at the test database.
import { afterAll, beforeAll, expect } from "bun:test";
import { createHmac } from "node:crypto";
import type { BrowsePage } from "@hype/contracts/market-browse";
import { objectIdHexAt } from "@hype/db/testing";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { setTestEnv } from "../../testing/test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

const {
	InventoryItemModel,
	MarketBuyOrderModel,
	MarketListingModel,
	MarketSaleModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { clearCache } = await import("../../services/stats/cache");

export { MarketListingModel, StoreItemModel };

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
export const MINUTE = 60_000;
export const DAY = 86_400_000;
/** The moment every "minutes ago" of the fixture counts from. */
export const now = Date.now();

export interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

export interface ErrorBody {
	error: { code: string; message: string };
}

let seq = 0;
async function makeUser(credits = 0): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `browser-${seq}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await UserModel.updateOne(
		{ _id: user.id },
		{ $set: { createdAt: new Date("2020-01-01"), steamId } }
	);
	await ProfileModel.create({
		credits,
		name: `browser-${seq}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

/** GET /api/market<path>, signed in as `user` when given. */
export const get = (path: string, user?: TestUser) =>
	app.request(`/api/market${path}`, {
		headers: user
			? { cookie: user.cookie, origin: ORIGIN }
			: { origin: ORIGIN },
	});

/** A page of the grid; fails the test unless the route answers 200. */
export async function browse(query = "", user?: TestUser): Promise<BrowsePage> {
	const res = await get(`/browse${query ? `?${query}` : ""}`, user);
	expect(res.status).toBe(200);
	return (await res.json()) as BrowsePage;
}

export const names = (page: BrowsePage) => page.items.map((g) => g.item.name);

/** Listing writes of the market package do this themselves once they settle. */
export const dropMarketCache = () => clearCache("market:overview");

export const oid = () => new mongoose.Types.ObjectId();
/**
 * A new ObjectId minted at `at`, as on a row the legacy import wrote then;
 * distinct on every call, since one import second wrote many rows.
 */
export const oidAt = (at: Date) =>
	new mongoose.Types.ObjectId(objectIdHexAt(at));
type Oid = ReturnType<typeof oid>;

export interface Fixture {
	alpha: Oid;
	beta: Oid;
	delta: Oid;
	gamma: Oid;
	/** Owns nothing, has no credits. */
	poor: TestUser;
	seller: TestUser;
	/** 400 credits (cents) and one copy of Alpha. */
	viewer: TestUser;
}

function listing(
	sellerId: string,
	itemId: Oid,
	price: number,
	minutesAgo: number,
	extra: Record<string, unknown> = {}
) {
	const at = new Date(now - minutesAgo * MINUTE);
	return {
		createdAt: at,
		itemId,
		price,
		sellerId,
		status: "active",
		updatedAt: at,
		...extra,
	};
}

const sale = (itemId: Oid, price: number, at: number, source = "listing") => ({
	buyerId: oid(),
	itemId,
	price,
	sellerId: oid(),
	soldAt: new Date(at),
	source,
});

async function seed(): Promise<Fixture> {
	const [seller, viewer, poor] = await Promise.all([
		makeUser(),
		makeUser(400),
		makeUser(),
	]);
	const [alpha, beta, gamma, delta] = await StoreItemModel.create([
		{ name: "Alpha Trail", price: 1000, quality: "Rare", type: "Trail" },
		{ name: "Beta Tag", price: 2000, quality: "Epic", type: "Name Tag" },
		{ name: "Gamma Dye", price: 800, quality: "Rare", type: "Chat Dye" },
		{ name: "Delta Trail", price: 300, quality: "Common", type: "Trail" },
	]);
	if (!(alpha && beta && gamma && delta)) {
		throw new Error("fixture items missing");
	}
	await MarketListingModel.insertMany(
		[
			// Alpha: two credit listings, lowest 300, newest 10 minutes ago.
			listing(seller.id, alpha._id, 500, 40),
			listing(seller.id, alpha._id, 300, 10),
			// Beta: one credit listing, the oldest.
			listing(seller.id, beta._id, 2000, 60),
			// Gamma: only a listing that asks for one Alpha (no credits on top).
			listing(seller.id, gamma._id, 0, 30, {
				forItems: true,
				wants: [{ itemId: alpha._id, quantity: 1 }],
			}),
			// Delta: a credit listing and one that asks for two Beta plus credits.
			listing(seller.id, delta._id, 100, 20),
			listing(seller.id, delta._id, 50, 5, {
				forItems: true,
				wants: [{ itemId: beta._id, quantity: 2 }],
			}),
			// Closed listings never show.
			listing(seller.id, beta._id, 1, 1, { status: "sold" }),
			listing(seller.id, beta._id, 1, 1, { status: "removed" }),
		],
		{ timestamps: false }
	);
	await MarketSaleModel.insertMany([
		sale(alpha._id, 400, now - MINUTE),
		sale(alpha._id, 600, now - 2 * MINUTE),
		sale(alpha._id, 300, now - 3 * DAY),
		// The same two players again within 7 days: a real sale, but it stays
		// out of every median, count and price line.
		{ ...sale(alpha._id, 9000, now - 4 * MINUTE), excluded: "repeat_pair" },
		// An item trade has no price: it stays out of every price figure.
		sale(gamma._id, 0, now - 3 * MINUTE, "item_trade"),
		// Older than a day: not "today".
		sale(beta._id, 1900, now - 2 * DAY),
	]);
	const order = (price: number, remaining: number, expiresIn: number) => ({
		expiresAt: new Date(now + expiresIn),
		itemId: beta._id,
		price,
		quantity: remaining,
		remaining,
		status: "open",
		userId: oid(),
	});
	await MarketBuyOrderModel.insertMany([
		order(1500, 2, DAY),
		// Expired but not swept yet: must not count.
		order(1800, 1, -DAY),
	]);
	// The viewer owns one Alpha. So does the seller, whose own Gamma listing is
	// still not "tradable" for them.
	await InventoryItemModel.create([
		{ itemId: alpha._id, steamId: viewer.steamId, userId: viewer.id },
		{ itemId: alpha._id, steamId: seller.steamId, userId: seller.id },
	]);
	return {
		alpha: alpha._id,
		beta: beta._id,
		delta: delta._id,
		gamma: gamma._id,
		poor,
		seller,
		viewer,
	};
}

/**
 * Seed the market once for the file and clean up after it. Returns a getter:
 * the fixture exists once `beforeAll` ran.
 */
export function setupMarketFixture(): () => Fixture {
	let fixture: Fixture | null = null;
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all(
			[MarketListingModel, MarketSaleModel, MarketBuyOrderModel].map((m) =>
				m.createIndexes()
			)
		);
		fixture = await seed();
		dropMarketCache();
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);
	return () => {
		if (!fixture) {
			throw new Error("the market fixture is not seeded yet");
		}
		return fixture;
	};
}
