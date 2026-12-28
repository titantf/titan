// bun test apps/server/src/services/stats/stock-waves.test.ts
// The records say how many waves TF2's own missions have, also before anyone
// finished one: the servers' lists have no count for them.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { missionTimesList } from "./mission-records";
import { setupStatsDatabase } from "./stats.fixtures";
import { STOCK_WAVES } from "./stock-waves";

setupStatsDatabase();

const ROOT = join(import.meta.dir, "../../../../..");
const LISTS = "apps/server/src/services/servers/map-pools/missions.json";
const PRESETS = "apps/web/src/lib/mvm/presets/missions.json";
/** "name|tier|waves|label" with no count. */
const UNCOUNTED = /(\w+)\|\w+\|0\|/g;
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

describe("waves of TF2's own missions", () => {
	test("the numbers are those of the game's files", () => {
		const presets: { file: string; waves: number }[] = JSON.parse(
			read(PRESETS)
		);
		expect(Object.fromEntries(STOCK_WAVES)).toEqual(
			Object.fromEntries(presets.map(({ file, waves }) => [file, waves]))
		);
	});

	test("every mission the lists have no count for is there", () => {
		const names = [...read(LISTS).matchAll(UNCOUNTED)].map(
			([, name]) => name ?? ""
		);
		expect(names.sort()).toEqual([...STOCK_WAVES.keys()].sort());
	});

	test("the records show them before anyone finished the mission", async () => {
		const { items } = await missionTimesList("mvm_bigrock");
		const waves = new Map(items.map((item) => [item.id, item.waves]));
		expect(waves.get("mvm_bigrock")).toBe(6);
		expect(waves.get("mvm_bigrock_advanced1")).toBe(7);
		expect(waves.get("mvm_bigrock_advanced2")).toBe(8);
		expect(items.filter((item) => item.waves === null)).toEqual([]);
	});
});
