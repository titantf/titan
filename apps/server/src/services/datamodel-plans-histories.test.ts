// Query-plan guards for the datamodel review (r5), public histories: the
// disconnect log and the coinflip, jackpot, giveaway, lottery, safe and
// trade histories page from indexes that end in `_id`. Each case profiles
// the real service function: no COLLSCAN, no blocking sort, bounded
// docsExamined.
import { describe, expect, test } from "bun:test";
import { ServerConnectModel } from "@hype/db";

import { expectIndexed, profiledReads, readsOn } from "../testing/plan-checks";
import { listEndedGiveaways } from "./casino/giveaway-reads";
import { lotteryHistory } from "./casino/lottery-reads";
import { safeHistory } from "./casino/safe-reads";
import { getHistory } from "./coinflip/coinflip-queries";
import { getJackpotHistory } from "./coinflip/jackpot-queries";
import { N, setupPlanDatabase, user } from "./datamodel-plans.fixtures";
import { loadPlayNumbers } from "./maps/detail-play";
import { listOffers } from "./market/trade-views";
import {
	queryRecentDisconnects,
	recentDisconnects,
} from "./servers/disconnects";
import { clearCache } from "./stats/cache";

setupPlanDatabase("histories", [
	"serverDisconnects",
	"coinflips",
	"jackpots",
	"giveaways",
	"lotteries",
	"safes",
	"tradeOffers",
]);

describe("public logs and round histories sort from {…, _id} indexes", () => {
	// MongoDB may leave a read out of its profile: a miss is measured again, a
	// real extra read, scan or sort fails every time.
	test(
		"GET /api/servers/disconnects reads 50 index entries, once per TTL",
		async () => {
			clearCache();
			const ops = await profiledReads(async () => {
				const a = await recentDisconnects();
				const b = await recentDisconnects();
				expect(b).toBe(a);
				expect(a).toHaveLength(50);
				expect(a[0]?.name).toBe(`p${N - 1}`);
			});
			expectIndexed(ops, "server_disconnects", 50);
			expect(readsOn(ops, "server_disconnects")).toHaveLength(1);
			const direct = await profiledReads(queryRecentDisconnects);
			expectIndexed(direct, "server_disconnects", 50);
		},
		{ retry: 2 }
	);

	test("server_connects keeps a {createdAt, _id} index", () => {
		const keys = ServerConnectModel.schema.indexes().map(([k]) => k);
		expect(keys).toContainEqual({ _id: -1, createdAt: -1 });
	});

	test("the joins of a map page come from the index alone", async () => {
		const now = new Date();
		await ServerConnectModel.collection.insertMany(
			Array.from({ length: 60 }, (_, i) => ({
				createdAt: new Date(now.getTime() - i * 1000),
				map: "pl_plan_joins",
				steamId: `s${i % 20}`,
			}))
		);
		const ops = await profiledReads(async () => {
			const play = await loadPlayNumbers("pl_plan_joins", now);
			expect(play.allTime.sessions).toBe(60);
			expect(play.allTime.uniquePlayers).toBe(20);
		});
		expectIndexed(ops, "server_connects", 0);
	});

	test(
		"coinflip and jackpot history pages (first and next)",
		async () => {
			const ops = await profiledReads(async () => {
				const first = await getHistory(undefined, 20);
				expect(first.items).toHaveLength(20);
				await getHistory(first.nextCursor ?? undefined, 20);
				const rounds = await getJackpotHistory(undefined, 20);
				expect(rounds.items).toHaveLength(20);
				await getJackpotHistory(rounds.nextCursor ?? undefined, 20);
			});
			// limit + 1 per branch of the cursor's $or.
			expectIndexed(ops, "coinflips", 42, 2);
			expectIndexed(ops, "jackpots", 42, 2);
		},
		{ retry: 2 }
	);

	test(
		"giveaway, lottery and safe history pages",
		async () => {
			const ops = await profiledReads(async () => {
				const g = await listEndedGiveaways({ limit: 20 });
				expect(g.items).toHaveLength(20);
				await listEndedGiveaways({
					cursor: g.nextCursor ?? undefined,
					limit: 20,
				});
				const l = await lotteryHistory({ limit: 20 });
				await lotteryHistory({ cursor: l.nextCursor ?? undefined, limit: 20 });
				const s = await safeHistory({ limit: 20 });
				expect(s.items).toHaveLength(20);
				await safeHistory({ cursor: s.nextCursor ?? undefined, limit: 20 });
			});
			expectIndexed(ops, "casino_giveaways", 42, 2);
			expectIndexed(ops, "casino_lotteries", 42, 2);
			// Two status values → two merged ranges per cursor branch.
			expectIndexed(ops, "casino_safes", 84, 2);
		},
		{ retry: 2 }
	);

	test(
		"trade history merges both sides in {endedAt, _id} order",
		async () => {
			const ops = await profiledReads(async () => {
				const first = await listOffers(String(user), "history", undefined, 20);
				expect(first.items).toHaveLength(20);
				await listOffers(
					String(user),
					"history",
					first.nextCursor ?? undefined,
					20
				);
			});
			expectIndexed(ops, "trade_offers", 90, 2);
		},
		{ retry: 2 }
	);
});
