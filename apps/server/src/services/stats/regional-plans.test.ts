// Query-plan guards for the region and country boards (same style as
// ../datamodel-plans.test.ts): every per-request query of a scoped board reads
// from an index in sort order. No COLLSCAN, no blocking sort, and a bounded
// number of documents however many players the scope has. Profiles its own
// `hype_test_*` database and drops it.
//   cd apps/server && bun test src/services/stats/regional-plans.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { CoinflipModel, mongoose, ProfileModel } from "@hype/db";

import { testDatabaseUrl } from "../../testing/db";
import { namespaceOf, profileOps, profileReads } from "../../testing/profiler";
import { clearCache } from "./cache";
import { casinoLeaderboard, WINNER_CHUNK } from "./casino-leaderboard";
import { dodgeballLeaderboard, overallLeaderboard } from "./leaderboards";
import { standingRanks } from "./player-standing";
import { loadRankTable, placeIn } from "./rank-table";
import { type Scope, scopeCountryValues } from "./scope";

const DB_URL = testDatabaseUrl("region_boards_plans");

/** Profiles: a scan or a blocking sort of a scope reads hundreds of them. */
const N = 3000;
/** Stored countries, both spellings: 30 % of the players are in Southeast Asia. */
const COUNTRIES = [
	"SG",
	"Singapore",
	"MY",
	"DE",
	"Germany",
	"GB",
	"US",
	"BR",
	"JP",
	"",
];
const SEA: Scope = { kind: "region", region: "sea" };
const MEA: Scope = { kind: "region", region: "mea" };
const SG: Scope = { code: "SG", kind: "country" };

type Op = Record<string, unknown> & {
	command?: Record<string, unknown>;
	docsExamined?: number;
	hasSortStage?: boolean;
	keysExamined?: number;
	ns?: string;
	planSummary?: string;
};

beforeAll(async () => {
	await mongoose.connect(DB_URL, { autoIndex: false });
	await ProfileModel.createCollection();
	await ProfileModel.syncIndexes();
	const userIds = Array.from(
		{ length: N },
		() => new mongoose.Types.ObjectId()
	);
	await ProfileModel.collection.insertMany(
		userIds.map((userId, i) => ({
			country: COUNTRIES[i % COUNTRIES.length],
			name: `p${i}`,
			score: i,
			stats: { srDodgeball: i % 3 === 0 ? i : 0 },
			steamId: String(76_561_198_600_000_000n + BigInt(i)),
			userId,
		})),
		{ ordered: false }
	);
	// One won coinflip each: the arcade board ranks them all.
	await CoinflipModel.collection.insertMany(
		userIds.map((winnerId, number) => ({ ended: true, number, winnerId })),
		{ ordered: false }
	);
}, 180_000);

afterAll(async () => {
	await mongoose.connection.dropDatabase();
	await mongoose.disconnect();
}, 60_000);

/** The reads of the player profiles. */
const profileReadsOf = (ops: Op[]) =>
	ops.filter(
		(op) =>
			String(op.ns).endsWith(".profiles") &&
			(op.command?.find || op.command?.aggregate || op.command?.count)
	);

/** Reads that filter by the scope's countries (the board queries themselves). */
const scoped = (ops: Op[]) =>
	ops.filter((op) =>
		JSON.stringify(op.command?.filter ?? op.command?.pipeline ?? "").includes(
			'"country"'
		)
	);

/**
 * Runs `fn` again while no read that the test checks was kept: MongoDB now and
 * then drops that entry and keeps those of other collections (#2200). So `fn`
 * clears the caches itself (query-plans.test.ts).
 */
async function profiled(
	fn: () => Promise<unknown>,
	checked: (ops: Op[]) => Op[] = (ops) => ops
): Promise<Op[]> {
	const { ops } = await profileReads(
		fn,
		{ op: { $in: ["query", "command"] } },
		(found) => checked(profileReadsOf(found as Op[])).length > 0
	);
	return profileReadsOf(ops as Op[]);
}

function expectIndexed(ops: Op[], maxDocs: number) {
	expect(ops.length).toBeGreaterThan(0);
	for (const op of ops) {
		expect(op.planSummary ?? "").not.toContain("COLLSCAN");
		expect(op.hasSortStage ?? false).toBe(false);
		expect(op.docsExamined ?? 0).toBeLessThanOrEqual(maxDocs);
	}
}

describe("scoped boards read from an index in sort order", () => {
	test("overall board of a region, of the largest region and of a country", async () => {
		for (const scope of [SEA, MEA, SG]) {
			const values = scopeCountryValues(scope)?.length ?? 0;
			// biome-ignore lint/performance/noAwaitInLoops: the profiler records one scope at a time
			const ops = await profiled(async () => {
				clearCache();
				const rows = await overallLeaderboard(25, scope);
				if (scope !== MEA) {
					expect(rows).toHaveLength(25);
					expect(rows[0]?.rank).toBe(1);
				}
			}, scoped);
			const board = scoped(ops);
			expectIndexed(board, 25);
			for (const op of board) {
				expect(op.planSummary ?? "").toContain(
					"{ country: 1, score: -1, _id: 1 }"
				);
				// One index range per stored country value, merged: about limit + values keys.
				expect(op.keysExamined ?? 0).toBeLessThanOrEqual(25 + 2 * values + 10);
			}
			// The global places come from one covered read of the score index.
			expectIndexed(
				ops.filter((op) => !board.includes(op)),
				0
			);
		}
	});

	test("the Southeast Asia board is the top of its 900 players", async () => {
		clearCache();
		const rows = await overallLeaderboard(3, SEA);
		// i % 10 in {0, 1, 2} are SG, Singapore, MY: the highest are 2992, 2991, 2990.
		expect(rows.map((r) => r.score)).toEqual([2992, 2991, 2990]);
		expect(rows.map((r) => r.globalRank)).toEqual([8, 9, 10]);
	});

	test("casino board of a region reads the profiles of the top winners only", async () => {
		const byUser = (found: Op[]) =>
			found.filter((op) =>
				JSON.stringify(op.command?.filter ?? "").includes('"userId"')
			);
		const ops = await profiled(async () => {
			clearCache();
			expect(await casinoLeaderboard(25, SEA)).toHaveLength(25);
		}, byUser);
		expectIndexed(byUser(ops), WINNER_CHUNK);
	});

	test("Dodgeball League of a region or country uses {country, rating, _id}", async () => {
		for (const scope of [SEA, SG]) {
			// biome-ignore lint/performance/noAwaitInLoops: the profiler records one scope at a time
			const ops = await profiled(async () => {
				const rows = await dodgeballLeaderboard(25, scope);
				expect(rows).toHaveLength(25);
				expect(rows[0]?.rank).toBe(1);
			});
			expectIndexed(ops, 25);
			for (const op of ops) {
				expect(op.planSummary ?? "").toContain(
					"country: 1, stats.srDodgeball: -1, _id: 1"
				);
			}
		}
	});

	test("the Global Dodgeball League keeps its own index", async () => {
		const ops = await profiled(async () => {
			expect(await dodgeballLeaderboard(25)).toHaveLength(25);
		});
		expectIndexed(ops, 25);
		for (const op of ops) {
			expect(op.planSummary ?? "").toContain(
				"{ stats.srDodgeball: -1, _id: 1 }"
			);
			expect(op.planSummary ?? "").not.toContain("country: 1");
		}
	});

	test("a player's region and country rank count index keys, not documents", async () => {
		const ops = await profiled(async () => {
			clearCache();
			// A player in the middle. For one of the best, the few documents above
			// them cost MongoDB as little as the keys, so it may read either.
			// From 1501 up, Singapore has 299 players and Malaysia 150.
			const ranks = await standingRanks({ country: "Singapore", score: 1501 });
			expect(ranks.country).toMatchObject({ code: "SG", rank: 299 });
			expect(ranks.region).toMatchObject({ id: "sea", rank: 449 });
		}, scoped);
		expectIndexed(scoped(ops), 0);
	});

	test("the shared rank table is one covered read of {country, score} (#1481)", async () => {
		const ops = await profiled(async () => {
			const table = await loadRankTable();
			expect(placeIn(table.everyone, N - 9)).toEqual({ rank: 9, total: N });
			expect(placeIn(table.countries.get("SG"), N - 9)).toEqual({
				rank: 1,
				total: (N / COUNTRIES.length) * 2,
			});
		});
		expect(ops).toHaveLength(1);
		expectIndexed(ops, 0);
	});

	test("no reply of the rank table read is larger than one batch (#2032)", async () => {
		const batch = 10;
		// Most totals on prod have a fraction.
		await ProfileModel.collection.updateMany({}, { $inc: { score: 0.25 } });
		const { ops, result } = await profileOps(() => loadRankTable(batch), {
			ns: namespaceOf("profiles"),
			op: { $in: ["command", "getmore"] },
		});
		expect(placeIn(result.everyone, N - 8.75)).toEqual({
			rank: 9,
			total: N,
		});
		const rows = ops.map((op) => Number(op.nreturned ?? 0));
		expect(Math.max(...rows)).toBe(batch);
		// Every player has another score: lists of them, not a row each (#5724).
		expect(rows.reduce((sum, n) => sum + n, 0)).toBeLessThan(N / 10);
	});
});
