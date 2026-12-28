/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
	BattlepassProgressView,
	CampaignSummary,
} from "@/components/progression/types";
import { CampaignHero } from "./campaign-hero";

const now = Date.parse("2026-12-09T00:00:00Z");
const campaign: CampaignSummary = {
	banner: "",
	ended: false,
	endsAt: "2027-02-01T00:00:00Z",
	id: "s2",
	name: "Season 2",
	slug: "season-2",
	startsAt: "2027-01-01T00:00:00Z",
};
const progress: BattlepassProgressView = {
	level: 0,
	maxSwords: 0,
	swords: 0,
	xp: 5,
	xpPerLevel: 100,
};

const hero = (startsAt: string) =>
	renderToStaticMarkup(
		<CampaignHero
			campaign={{ ...campaign, startsAt }}
			maxLevel={50}
			now={now}
			progress={progress}
			rewardCount={50}
		/>
	);

describe("CampaignHero", () => {
	test("a pass yet to start counts no XP to the next tier (#3057)", () => {
		const html = hero("2027-01-01T00:00:00Z");
		expect(html).toContain("Starts 1 Jan 2027");
		expect(html).not.toContain("to tier");
	});

	test("a running pass does", () => {
		const html = hero("2026-12-01T00:00:00Z");
		expect(html).toContain("Ends in");
		expect(html).toContain("to tier 1");
	});
});
