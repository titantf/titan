import { describe, expect, test } from "bun:test";
import type { PlayerMissionTimes } from "@hype/contracts/mission-times";
import { renderToStaticMarkup } from "react-dom/server";

import { ProfileMissions } from "./profile-missions";

const ADA = "76561198700000001";

const times = (total: number): PlayerMissionTimes => ({
	invalid: [],
	items: [
		{
			completedAt: "2026-12-01T12:00:00.000Z",
			extended: false,
			id: "mvm_decoy_adv_ambush",
			map: "mvm_decoy",
			name: "Ambush",
			record: false,
			seconds: 600,
			x1000: false,
		},
	],
	runs: { bestRank: null, missions: total, records: 0, runs: total, stars: 0 },
	total,
});

const shown = (data: PlayerMissionTimes | null) =>
	renderToStaticMarkup(<ProfileMissions data={data} steamId={ADA} />);

describe("the MvM records of a profile", () => {
	test("a shortened list leads to every run", () => {
		const html = shown(times(29));
		expect(html).toContain("1 of 29 mission times");
		expect(html).toContain(`/u/${ADA}/runs`);
		expect(html).toContain("See every run");
		expect(html).toContain(`/u/${ADA}/collection/mvm`);
	});

	test("a whole list has no such link", () => {
		const html = shown(times(1));
		expect(html).toContain("Ambush");
		expect(html).not.toContain("See every run");
	});

	test("nothing for a player without a run", () => {
		expect(shown(null)).toBe("");
		expect(shown({ ...times(0), items: [] })).toBe("");
	});
});
