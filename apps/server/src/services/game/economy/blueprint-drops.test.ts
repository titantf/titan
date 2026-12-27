// Blueprint drops (#1895): the pick follows the list, a catalog without them
// drops none, and a mission gives each lucky player one.
import { describe, expect, test } from "bun:test";
import { BLUEPRINT_ITEMS } from "@hype/contracts/blueprint-items";
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import type { LootResult } from "@hype/game-contract";

import { ensureWeaponKitItems } from "../../inventory/weapon-kit-items";
import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import { dropMissionBlueprints, rollBlueprint } from "./blueprint-drops";
import {
	A,
	B,
	joined,
	loot,
	profileOf,
	resultOf,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";

setupEconomyTests();

const session = undefined as unknown as EventCtx["session"];

/** A context that only notes what was granted, for an event that took `lateMs` to arrive. */
function noting(lateMs = 0) {
	const grants: { reason: string; userId: string }[] = [];
	const found: unknown[] = [];
	const grant = (
		userId: unknown,
		rewards: Reward[],
		opts: { reason: string }
	) => {
		grants.push({ reason: opts.reason, userId: String(userId) });
		found.push(
			...rewards.map((reward) => (reward.kind === "item" ? reward.found : null))
		);
		return Promise.resolve({});
	};
	const receivedAt = new Date();
	const ctx = {
		occurredAt: new Date(receivedAt.getTime() - lateMs),
		receivedAt,
		rewards: { grant },
		session,
	} as unknown as EventCtx;
	return { ctx, found, grants };
}

describe("blueprint drops", () => {
	test("drop none while the catalog has none", async () => {
		expect(await rollBlueprint({ session }, 1)).toBeNull();
	});

	test("one in one always drops one of the list", async () => {
		await ensureWeaponKitItems();
		const names = new Set(BLUEPRINT_ITEMS.map(({ name }) => name));
		const drops = await Promise.all(
			Array.from({ length: 20 }, () => rollBlueprint({ session }, 1))
		);
		for (const drop of drops) {
			expect(names.has(drop?.name ?? "")).toBe(true);
		}
		await StoreItemModel.updateMany({}, { $set: { retiredAt: new Date() } });
		expect(await rollBlueprint({ session }, 1)).toBeNull();
	});

	test("a mission gives one to each lucky player with an account", async () => {
		await ensureWeaponKitItems();
		const sim = await simServer();
		await joined(sim, A);
		await joined(sim, B);
		const { ctx, grants } = noting();
		const nobody = "76561190000000001";
		const drops = await dropMissionBlueprints(ctx, [A, nobody, B], 1);
		expect(drops.map(({ steamId }) => steamId)).toEqual([A, B]);
		expect(grants).toEqual([
			{ reason: "loot:mission", userId: String((await profileOf(A))?.userId) },
			{ reason: "loot:mission", userId: String((await profileOf(B))?.userId) },
		]);
		expect(await dropMissionBlueprints(ctx, [], 1)).toEqual([]);
	});

	test("the website tells of one the game is too late to tell of", async () => {
		await ensureWeaponKitItems();
		const sim = await simServer();
		await joined(sim, A);
		for (const [lateMs, untold] of [
			[5000, false],
			[5 * 60_000, true],
		] as const) {
			const { ctx, found } = noting(lateMs);
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other
			await dropMissionBlueprints(ctx, [A], 1);
			expect(found).toEqual([{ method: "drop", untold }]);
		}
	});

	test("the play timer tells the plugin of every item it gave", async () => {
		await ensureWeaponKitItems();
		const sim = await simServer();
		await joined(sim, A);
		const rows = Array.from({ length: 6 }, () =>
			loot(sim, A, { kind: "item", source: "timer" })
		);
		const { responses } = await sim.flush();
		let told = 0;
		for (const row of rows) {
			const [answer] = resultOf(sim, responses, row.seq);
			if (answer?.status === "applied") {
				const { granted, skipped } = answer.result as LootResult;
				told += granted.items.length;
				// Nothing but blueprints is in this catalog, so an answer has either.
				expect(granted.items.length === 0).toBe(skipped !== undefined);
			}
		}
		const userId = (await profileOf(A))?.userId;
		expect(await InventoryItemModel.countDocuments({ userId })).toBe(told);
	});
});
