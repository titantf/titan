// The pages of the finished MvM runs go back to the first run, however many
// rows are saved (#4455).
//   cd apps/server && bun test src/services/stats/mission-runs-pages.test.ts
import { describe, expect, test } from "bun:test";
import { NovusMissionCompletionModel } from "@hype/db";

import { MISSION_RUN_ROWS } from "./mission-runs";
import { idsOf, list, MINUTE, saveRun } from "./mission-runs.fixtures";
import { ago, ObjectId, setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const TEAM = 100;

/** Saves `count` runs of a full x1000 team, all newer than an hour. */
const saveMany = (count: number) =>
	NovusMissionCompletionModel.collection.insertMany(
		Array.from({ length: count }, (_, run) => {
			const sessionId = new ObjectId();
			return Array.from({ length: TEAM }, (_player, slot) => ({
				completedAt: ago((run + 1) * 1000),
				map: "mvm_coaltown",
				popfile: "",
				sessionId,
				steamId: `765611987${String(slot).padStart(8, "0")}`,
				teamSize: TEAM,
				time: 300,
				unranked: "",
				waves: 2,
				x1000: true,
			}));
		}).flat()
	);

describe("pages of the runs", () => {
	test("the first run is on the last page after more than 5,000 rows", async () => {
		const first = await saveRun({ completedAt: ago(60 * MINUTE) });
		await saveMany(51);
		const last = await list({ page: 3 });
		expect([last.page, last.pages, last.total]).toEqual([3, 3, 52]);
		expect(last.items.map(({ id }) => id).at(-1)).toBe(String(first));
	});

	test("every run is on one page only, also runs of one moment", async () => {
		const completedAt = ago(MINUTE);
		const saved = await Promise.all(
			Array.from({ length: MISSION_RUN_ROWS + 5 }, () =>
				saveRun({ completedAt })
			)
		);
		const shown = [
			...(await idsOf({ page: 1 })),
			...(await idsOf({ page: 2 })),
		];
		expect(shown.toSorted()).toEqual(saved.map(String).toSorted());
	});

	test("a page after the last one is the last one", async () => {
		const run = await saveRun();
		const { items, page, pages } = await list({ page: 9 });
		expect([page, pages]).toEqual([1, 1]);
		expect(items.map(({ id }) => id)).toEqual([String(run)]);
	});
});
