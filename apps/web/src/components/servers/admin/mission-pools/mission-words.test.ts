import { describe, expect, test } from "bun:test";

import type {
	ListedMission,
	MissionTargetRow,
} from "@hype/contracts/staff-mission-pools";

import {
	ANY,
	makerOptions,
	missionDetail,
	missionText,
	passes,
	placesText,
} from "./mission-words";

const mission = (patch: Partial<ListedMission> = {}): ListedMission => ({
	label: "Doe's Doom",
	maker: null,
	makerId: null,
	map: "mvm_decoy",
	name: "mvm_decoy_advanced",
	needsRafmod: false,
	sha256: null,
	source: "stock",
	tier: "advanced",
	waves: 7,
	...patch,
});
const byAnn = mission({
	maker: "Ann",
	makerId: "a1",
	needsRafmod: true,
	source: "maker",
	waves: 1,
});

const TARGETS: MissionTargetRow[] = [
	{ target: { scope: "global" as const }, name: "All servers" },
	{ target: { scope: "template" as const, templateId: "t1" }, name: "MvM" },
	{ target: { scope: "server" as const, serverId: "s1" }, name: "Tokyo 1" },
	{ target: { scope: "server" as const, serverId: "s2" }, name: "Tokyo 2" },
].map((row) => ({ ...row, poolId: null, poolName: null, serverIds: [] }));

describe("mission words", () => {
	test("says what a mission is and who made it", () => {
		expect(missionDetail(mission())).toBe("Advanced, 7 waves, TF2");
		expect(missionDetail(mission({ waves: 0 }))).toBe("Advanced, TF2");
		expect(missionDetail(byAnn)).toBe("Advanced, 1 wave, by Ann, needs rafmod");
		expect(missionText(byAnn)).toContain("mvm_decoy_advanced Doe's Doom");
	});

	test("filters by difficulty and by who made it", () => {
		const any = { maker: ANY, tier: ANY } as const;
		expect(passes(byAnn, any)).toBe(true);
		expect(passes(byAnn, { ...any, tier: "expert" })).toBe(false);
		const options = makerOptions([mission(), byAnn]);
		expect(options.map(({ label }) => label)).toEqual([
			"Made by anyone",
			"Players",
			"TF2",
			"Player",
		]);
		expect(options.at(-1)).toEqual({
			label: "Player",
			options: [{ label: "Ann", value: "maker a1" }],
		});
		expect(passes(byAnn, { ...any, maker: "maker a1" })).toBe(true);
		expect(passes(mission(), { ...any, maker: "maker a1" })).toBe(false);
		expect(passes(mission(), { ...any, maker: "source stock" })).toBe(true);
	});

	test("names where a pool plays", () => {
		const nowhere = { forAll: false, serverIds: [], templateIds: [] };
		expect(placesText(nowhere, TARGETS)).toBeNull();
		expect(
			placesText({ ...nowhere, forAll: true, templateIds: ["t1"] }, TARGETS)
		).toBe("All servers, Template MvM");
		expect(
			placesText(
				{ forAll: true, serverIds: ["s1", "s2"], templateIds: ["t1"] },
				TARGETS
			)
		).toBe("All servers, Template MvM, Tokyo 1 and 1 more");
	});
});
