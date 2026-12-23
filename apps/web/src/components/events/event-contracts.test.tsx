import { describe, expect, test } from "bun:test";
import type { PlayerContractSummary } from "@hype/contracts/player-contracts";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { EventContracts } from "./event-contracts";

const contract = (id: string, name: string): PlayerContractSummary => ({
	author: { avatar: "", name: "Example Host", steamId: "76561197960265729" },
	completions: 0,
	createdAt: "2026-12-20T00:00:00.000Z",
	description: `About ${name}`,
	endsAt: null,
	id,
	itemRewards: [],
	name,
	rewardCents: 500,
	runLimitHours: 24,
	slots: 4,
	slotsLeft: 3,
	status: "live",
	tasks: [],
});

describe("the contracts on an event's page (#1148)", () => {
	test("lists each linked contract, in order, with a link to it", () => {
		const html = renderWithSwitches(
			<EventContracts
				contracts={[contract("c1", "Medic Duty"), contract("c2", "Boss Hunt")]}
			/>,
			allSwitches(true)
		);
		expect(html).toContain('id="event-contracts"');
		expect(html).toContain('href="/workshop/contracts/c1"');
		expect(html).toContain('href="/workshop/contracts/c2"');
		expect(html.indexOf("Medic Duty")).toBeLessThan(html.indexOf("Boss Hunt"));
		expect(html).toContain("3 of 4 left");
	});
});
