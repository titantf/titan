import { describe, expect, test } from "bun:test";

import {
	missionEdit,
	missionFilters,
	missionOf,
	missionSubtitle,
} from "./mission-rules";

describe("missionFilters", () => {
	test("no filter, no condition", () => {
		expect(missionFilters({})).toEqual([]);
		expect(missionFilters({ missionMaps: [], tiers: [], waves: [] })).toEqual(
			[]
		);
	});

	test("one condition per filter", () => {
		expect(
			missionFilters({
				missionMaps: ["mvm_decoy"],
				rafmod: "no",
				tiers: ["expert"],
				waves: ["short", "medium", "long"],
			})
		).toEqual([
			{ "mission.map": { $in: ["mvm_decoy"] } },
			{ "mission.tier": { $in: ["expert"] } },
			{
				$or: [
					{ "mission.waveCount": { $gte: 1, $lte: 3 } },
					{ "mission.waveCount": { $gte: 4, $lte: 6 } },
					{ "mission.waveCount": { $gte: 7 } },
				],
			},
			{ "mission.needsRafmod": false },
		]);
	});
});

test("the card says map, waves and difficulty", () => {
	expect(
		missionSubtitle({ map: "mvm_decoy", tier: "advanced", waveCount: 7 })
	).toBe("mvm_decoy, 7 waves, Advanced");
	expect(missionSubtitle({ map: "mvm_decoy", tier: "666", waveCount: 1 })).toBe(
		"mvm_decoy, 1 wave, 666"
	);
});

test("only a mission of the Mission Maker has a mission part", () => {
	expect(missionOf({ type: "Mission" })).toBeNull();
	expect(missionOf({ mission: { map: "mvm_decoy" }, type: "Map" })).toBeNull();
	expect(
		missionOf({ mission: { map: "mvm_decoy" }, type: "Mission" })?.map
	).toBe("mvm_decoy");
});

test("an edit writes the four page fields and nothing else", () => {
	const input = {
		description: "Text",
		file: "https://example.test/a.zip",
		missionTypes: ["Expert"],
		tags: ["MvM"],
		thumbnail: "https://img.test/a.png",
		title: "  Big Bots  ",
	};
	const edit = missionEdit(input);
	expect(Object.keys(edit).sort()).toEqual([
		"description",
		"tags",
		"thumbnail",
		"title",
	]);
	expect(edit.title).toBe("Big Bots");
});
