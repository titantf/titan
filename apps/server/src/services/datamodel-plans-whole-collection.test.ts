// Query-plan guards for reads that go over a whole collection: the world map
// counts every profile from an index, the hourly avatar job goes over them
// once, and a profile page asks nothing about a player who is not married.
import { beforeAll, describe, expect, test } from "bun:test";
import { MarriageModel, ProfileModel } from "@hype/db";

import { readsOn } from "../testing/plan-checks";
import { profileReads } from "../testing/profiler";
import { backfillAvatars } from "./admin/avatars";
import { coupleOf, profileCouple } from "./chat/couples";
import { N, setupPlanDatabase } from "./datamodel-plans.fixtures";
import { clearCache } from "./stats/cache";
import { worldMap } from "./stats/worldmap";

setupPlanDatabase("whole_collection", ["profiles"]);

const PARTNERS = ["76561198100000001", "76561198100000002"] as const;
const SINGLE = "76561198100000003";

beforeAll(async () => {
	await MarriageModel.syncIndexes();
	await MarriageModel.create({
		score: 5,
		since: new Date(),
		sourceSteamId: PARTNERS[0],
		targetSteamId: PARTNERS[1],
	});
	await ProfileModel.collection.updateMany(
		{ steamId: { $in: [...PARTNERS] } },
		{ $set: { country: "DE" } }
	);
}, 60_000);

describe("reads over a whole collection", () => {
	test("the world map counts all profiles without opening one", async () => {
		const { ops, result } = await profileReads(
			worldMap,
			{},
			(found) => readsOn(found, "profiles").length >= 2
		);
		expect(result.allTime).toEqual({ countries: { DE: 2 }, total: N });
		const [allTime] = readsOn(ops, "profiles").filter((op) => op.command?.hint);
		expect(allTime?.planSummary).toContain("IXSCAN");
		expect(allTime?.docsExamined).toBe(0);
	});

	test("the avatar job goes over the profiles once", async () => {
		const fetchImpl = (() =>
			Promise.resolve(
				Response.json({ response: { players: [] } })
			)) as unknown as typeof fetch;
		const { ops, result } = await profileReads(
			() =>
				backfillAvatars({
					apiKey: "k",
					fetchImpl,
					wait: () => Promise.resolve(true),
				}),
			{},
			(found) => readsOn(found, "profiles").length > 0
		);
		expect(result.missingBefore).toBe(N);
		expect(result.batches).toBe(16);
		expect(readsOn(ops, "profiles")).toHaveLength(1);
	});

	test("a profile page reads nothing for a player who is not married", async () => {
		clearCache();
		expect((await profileCouple(PARTNERS[0]))?.id).toBe(
			String((await coupleOf(PARTNERS[1]))?.id)
		);
		const { ops } = await profileReads(
			async () => {
				expect(await profileCouple(SINGLE)).toBeNull();
				await ProfileModel.findOne({ steamId: SINGLE }).lean();
			},
			{},
			(found) => readsOn(found, "profiles").length > 0
		);
		expect(
			ops.filter((op) => String(op.ns).endsWith(".marriages"))
		).toHaveLength(0);
	});
});
