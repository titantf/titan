import { describe, expect, test } from "bun:test";

import { mapThenMission, missionTitle, missionWithMap } from "./mission-name";

describe("a mission named with its map", () => {
	test("has both names", () => {
		const mission = { map: "mvm_decoy", name: "Doe's Drill" };
		expect(mapThenMission(mission)).toBe("Decoy: Doe's Drill");
		expect(missionWithMap(mission)).toBe("Doe's Drill (Decoy)");
	});

	test("is written once when it is the map's own", () => {
		const mission = { map: "mvm_hellburg", name: "Hellburg" };
		expect(mapThenMission(mission)).toBe("Hellburg");
		expect(missionWithMap(mission)).toBe("Hellburg");
		expect(missionTitle(mission, "records")).toBe("Hellburg: MvM records");
	});

	test("has its map in the title of its page", () => {
		const expert = { map: "mvm_origins", name: "Expert" };
		expect(missionTitle(expert, "records")).toBe(
			"Expert (Origins): MvM records"
		);
		expect(missionTitle(expert, "run")).toBe("Expert (Origins): MvM run");
	});

	test("has a shorter title when the whole one would be cut", () => {
		expect(
			missionTitle(
				{ map: "mvm_adventure_of_30wave_ep2", name: "Hard Premium" },
				"records"
			)
		).toBe("Hard Premium (Adventure of 30 Wave Episode 2): MvM");
		expect(
			missionTitle(
				{ map: "mvm_ma_ep15_3_v5a", name: "The Way to the Main Base" },
				"records"
			)
		).toBe("The Way to the Main Base: MvM records");
	});
});
