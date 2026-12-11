// Query-plan guards for the datamodel review (r5), indexes: partial indexes
// are implied by their queries, userId-only lookups have a userId-prefixed
// index, leaderboards and wave lists sort from compound indexes, and unused
// single-field indexes stay dropped. Each case profiles the real service
// function or explains the exact query shape.
import { describe, expect, test } from "bun:test";
import {
	BankItemModel,
	CollectionSlotModel,
	CommunityChallengeContributionModel,
	InventoryItemModel,
	LoadoutSlotModel,
	MvmWaveModel,
	NovusWaveModel,
} from "@hype/db";

import {
	expectIndexed,
	explainFind,
	profiledReads,
} from "../testing/plan-checks";
import { hasHadPlus } from "./commerce/plus";
import {
	N,
	oid,
	raw,
	setupPlanDatabase,
	t0,
	user,
} from "./datamodel-plans.fixtures";
import { compactEvents } from "./game/core/audit";
import { ownedCounts } from "./inventory/queries";
import { dodgeballLeaderboard } from "./stats/leaderboards";

setupPlanDatabase("indexes", [
	"gameEvents",
	"collectionSlots",
	"promotionClaims",
	"profiles",
]);

describe("partial and userId-prefixed indexes", () => {
	test("game-event-compact reads only the due rows", async () => {
		const ops = await profiledReads(async () => {
			expect(await compactEvents(new Date())).toBe(100);
		});
		expectIndexed(ops, "game_events", 100);
	});

	test("collection book counts a user's slots from the index", async () => {
		const ops = await profiledReads(async () => {
			const counts = await ownedCounts(CollectionSlotModel, user);
			expect(counts.size).toBe(N / 3);
		});
		expectIndexed(ops, "collection", 0);
	});

	test("hasHadPlus probes promotion_claims by userId", async () => {
		const ops = await profiledReads(async () => {
			expect(await hasHadPlus({ plusUntil: null, userId: oid() })).toBe(false);
		});
		expectIndexed(ops, "promotion_claims", 0);
	});

	test("/stats Dodgeball League reads only ranked profiles from the index", async () => {
		const ops = await profiledReads(async () => {
			const rows = await dodgeballLeaderboard(25);
			expect(rows).toHaveLength(25);
			expect(rows[0]?.s1.skillRating).toBe(N - 50);
		});
		expectIndexed(ops, "profiles", 25);
	});
});

describe("leaderboard and wave lists", () => {
	test("community week top contributors use {weekId, points, _id}", async () => {
		const weekId = oid();
		await raw(CommunityChallengeContributionModel, (i) => ({
			points: i % 997,
			steamId: `s${i}`,
			userId: oid(),
			weekId,
		}));
		const { docs, plan } = await explainFind(
			CommunityChallengeContributionModel.find(
				{ weekId },
				{ points: 1, userId: 1 }
			)
				.sort({ points: -1, _id: 1 })
				.limit(10)
		);
		expect(plan).not.toContain('"SORT"');
		expect(docs).toBeLessThanOrEqual(10);
	});

	test("novus / mvm latest waves of missions use {missionId, playedAt}", async () => {
		const missions = [oid(), oid()];
		for (const model of [NovusWaveModel, MvmWaveModel]) {
			// biome-ignore lint/performance/noAwaitInLoops: one model at a time
			await raw(model, (i) => ({
				missionId: missions[i % 2],
				playedAt: new Date(t0 + i * 1000),
				steamId: `s${i}`,
				time: i % 300,
			}));
			const { docs, plan } = await explainFind(
				model
					.find({ missionId: { $in: missions } })
					.sort({ playedAt: -1 })
					.limit(50)
			);
			expect(plan).not.toContain('"SORT"');
			expect(docs).toBeLessThanOrEqual(100);
		}
	});
});

describe("unused single-field indexes stay dropped", () => {
	test("item collections declare no steamId / itemId-only index", () => {
		for (const model of [
			InventoryItemModel,
			BankItemModel,
			LoadoutSlotModel,
			CollectionSlotModel,
		]) {
			const keys = model.schema.indexes().map(([k]) => JSON.stringify(k));
			expect(keys).not.toContain(JSON.stringify({ steamId: 1 }));
			expect(keys).not.toContain(JSON.stringify({ itemId: 1 }));
		}
	});
});
