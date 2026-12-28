// The records pages write a mission's difficulty next to its name. A mission on
// none of our lists has the tier "other", and its popfile says how hard it is.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	MISSION_TIER_WORDS,
	missionDifficulty,
} from "../../packages/contracts/src/mission-difficulty";
import {
	MISSION_TIER_LABELS,
	type MissionTier,
} from "../../packages/contracts/src/staff-map-pools";

const ROOT = join(import.meta.dir, "..", "..");
const SERVERS = "apps/server/src/services/servers";
const PAGES = "apps/web/src/components/stats";
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** Every listed mission: `name|tier|waves|label; name|tier|waves|label` by map. */
const listed = [
	`${SERVERS}/map-pools/missions.json`,
	`${SERVERS}/mission-pools/missions-archive.json`,
].flatMap((path) =>
	Object.entries(JSON.parse(read(path)) as Record<string, string>).flatMap(
		([map, row]) =>
			row.split("; ").map((cell) => {
				const [name = "", tier = ""] = cell.split("|");
				return {
					id: name.toLowerCase(),
					map: map.toLowerCase(),
					tier: tier as MissionTier,
				};
			})
	)
);

describe("the difficulty of a mission", () => {
	test("a listed one has the tier of the list", () => {
		expect(
			missionDifficulty({
				id: "mvm_mannhattan",
				map: "mvm_mannhattan",
				tier: "intermediate",
			})
		).toBe("Intermediate");
	});

	test("one on no list has the difficulty its popfile names", () => {
		const of = (map: string, id: string) =>
			missionDifficulty({ id, map, tier: "other" });
		expect(of("cp_foundry", "int_turbulence_tumult")).toBe("Intermediate");
		expect(of("koth_king", "666_nightmare")).toBe("666");
		expect(of("mvm_new", "mvm_new_adv_night_shift")).toBe("Advanced");
		expect(of("mvm_new", "mvm_new")).toBeNull();
		expect(of("mvm_new", "mvm_new_night_shift")).toBeNull();
	});

	test("the popfile and the list agree for every mission named by the template", () => {
		const named = listed.filter(({ id, map }) =>
			MISSION_TIER_WORDS.has(id.slice(map.length + 1).split("_")[0] ?? "")
		);
		expect(named.length).toBeGreaterThan(1000);
		const wrong = named.filter(
			({ id, map, tier }) =>
				missionDifficulty({ id, map, tier: "other" }) !==
				MISSION_TIER_LABELS[tier]
		);
		expect(wrong).toEqual([]);
	});

	test.each([
		"mission-board.tsx",
		"mission-book/book-mission.tsx",
		"mission-run-list.tsx",
		"mission-run.tsx",
	])("%s writes it with missionDifficulty", (page) => {
		const source = read(`${PAGES}/${page}`);
		expect(source).toContain("missionDifficulty(mission)");
		expect(source).not.toContain("MISSION_TIER_LABELS");
	});
});
