// Query-plan guards for hot public reads (perf findings): leaderboards sort
// from an index (no in-memory SORT over every profile), market listing
// cursors include their _id tie-breaker, the directory counts from metadata,
// and viewer-independent aggregates are computed once per TTL.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { testDatabaseUrl } from "../testing/db";
import { readsOn } from "../testing/plan-checks";
import { profileReads } from "../testing/profiler";
import { leaderboardPlayers } from "./game/players-chat/reads";
import {
	dodgeballLeaderboard,
	dodgeballRecords,
	resetDodgeballCaches,
} from "./game/presentation-gamemodes/dodgeball";
import {
	listingOverview,
	listingsForItem,
	listingsOfUser,
} from "./market/listings";
import { communityStats, searchProfiles } from "./social/directory";
import { clearCache } from "./stats/cache";
import { topProfilesByScore } from "./stats/player-ref";

const DB_URL =
	process.env.QUERY_PLANS_TEST_DATABASE_URL ?? testDatabaseUrl("query_plans");

const PROFILES = 3000;
const seller = new mongoose.Types.ObjectId();
let itemId = new mongoose.Types.ObjectId();

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: true });
	await Promise.all(
		[
			ProfileModel,
			MarketListingModel,
			StoreItemModel,
			UserModel,
			InventoryItemModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
	const base = 76_561_198_500_000_000n;
	await ProfileModel.insertMany(
		Array.from({ length: PROFILES }, (_, i) => ({
			country: i % 3 === 0 ? "SG" : "US",
			name: `p${i}`,
			score: i % 500,
			stats:
				i % 10 === 0
					? {
							shDodgeballS2: i,
							speedDodgeballS2: i % 77,
							srDodgeballS2: i % 13,
						}
					: {},
			steamId: String(base + BigInt(i)),
			userId: new mongoose.Types.ObjectId(),
		}))
	);
	const [item] = await StoreItemModel.create([
		{ name: "Hat", price: 1000, quality: "Rare", type: "Cosmetic" },
	]);
	itemId = item?._id as mongoose.Types.ObjectId;
	await MarketListingModel.insertMany(
		Array.from({ length: 400 }, (_, i) => ({
			itemId,
			price: 100 + (i % 7),
			sellerId: i % 2 === 0 ? seller : new mongoose.Types.ObjectId(),
			status: i % 5 === 0 ? "sold" : "active",
		}))
	);
}, 120_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/**
 * The queries and commands `fn` runs (no updates). It can run `fn` again when
 * the profiler kept fewer than `min` reads of `collection`, so `fn` clears the
 * caches itself: a second run that reads from the cache would count too few.
 */
const profiled = async (
	fn: () => Promise<unknown>,
	collection: string,
	min = 1
) =>
	(
		await profileReads(
			fn,
			{ op: { $in: ["query", "command"] } },
			(ops) => readsOn(ops, collection).length >= min
		)
	).ops;

describe("leaderboards sort from an index", () => {
	test("score leaderboards (site and game) have no blocking sort", async () => {
		const ops = await profiled(
			async () => {
				clearCache();
				await topProfilesByScore(25);
				await leaderboardPlayers({ page: 40, size: 6 });
				await leaderboardPlayers({ country: "SG", page: 3, size: 6 });
			},
			"profiles",
			3
		);
		const found = readsOn(ops, "profiles");
		expect(found.length).toBeGreaterThanOrEqual(3);
		for (const op of found) {
			expect(op.planSummary).not.toContain("COLLSCAN");
			expect(op.hasSortStage ?? false).toBe(false);
		}
	});

	test("game leaderboard pages are cached", async () => {
		const ops = await profiled(async () => {
			clearCache();
			await leaderboardPlayers({ page: 7, size: 6 });
			await leaderboardPlayers({ page: 7, size: 6 });
		}, "profiles");
		expect(readsOn(ops, "profiles")).toHaveLength(1);
	});

	test("dodgeball leaderboards and records use the partial indexes", async () => {
		const ops = await profiled(
			async () => {
				resetDodgeballCaches();
				for (const metric of ["sr", "speed", "high"] as const) {
					// biome-ignore lint/performance/noAwaitInLoops: profiled one at a time
					await dodgeballLeaderboard({ metric, page: 1, season: 2 });
				}
				await dodgeballRecords();
			},
			"profiles",
			4
		);
		const found = readsOn(ops, "profiles");
		expect(found.length).toBeGreaterThanOrEqual(4);
		for (const op of found) {
			expect(op.planSummary).not.toContain("COLLSCAN");
			expect(op.hasSortStage ?? false).toBe(false);
		}
	});
});

describe("market", () => {
	test("listing cursors sort from {…, _id} indexes", async () => {
		const ops = await profiled(
			async () => {
				const page = await listingsForItem(itemId, undefined, 20);
				await listingsForItem(itemId, page.nextCursor ?? undefined, 20);
				await listingsOfUser(seller, undefined, 20);
			},
			"market_listings",
			3
		);
		const found = readsOn(ops, "market_listings");
		expect(found.length).toBeGreaterThanOrEqual(3);
		for (const op of found) {
			expect(op.hasSortStage ?? false).toBe(false);
			// limit + 1 per branch of the cursor's $or (a merge of two ranges).
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(42);
		}
	});

	test("the overview is aggregated once per TTL", async () => {
		const ops = await profiled(async () => {
			clearCache();
			const a = await listingOverview();
			const b = await listingOverview();
			expect(b).toEqual(a);
			expect(a[0]?.count).toBe(320);
		}, "market_listings");
		expect(
			ops.filter(
				(op) =>
					String(op.ns).endsWith(".market_listings") && op.command?.aggregate
			)
		).toHaveLength(1);
	});
});

describe("directory and community stats", () => {
	test("an unfiltered directory page counts from metadata, not a scan", async () => {
		const ops = await profiled(
			() => searchProfiles(undefined, 10, 24),
			"profiles"
		);
		for (const op of readsOn(ops, "profiles")) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
		}
		const page = await searchProfiles(undefined, 10, 24);
		expect(page.total).toBe(PROFILES);
		expect(page.items).toHaveLength(24);
	});

	test("a name search stays inside the {name} index ranges", async () => {
		const ops = await profiled(() => searchProfiles("P12", 1, 24), "profiles");
		const found = readsOn(ops, "profiles");
		for (const op of found) {
			expect(op.planSummary).not.toContain("COLLSCAN");
			expect(op.keysExamined ?? 0).toBeLessThan(200);
		}
		const page = await searchProfiles("P12", 1, 24);
		// p12, p120…p129, p1200…p1299
		expect(page.total).toBe(111);
	});

	test("community stats are computed once per TTL", async () => {
		const ops = await profiled(
			async () => {
				clearCache();
				await communityStats();
				await communityStats();
			},
			"profiles",
			6
		);
		// Three windows × (joined, logged in), once.
		expect(readsOn(ops, "profiles")).toHaveLength(6);
	});
});
