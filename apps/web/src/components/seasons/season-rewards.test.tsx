import { describe, expect, test } from "bun:test";
import type { SeasonDto } from "@hype/contracts/progression";
import { SEASON_REWARD_TIERS } from "@hype/contracts/season-rewards";
import { renderToStaticMarkup } from "react-dom/server";

import { seasonRosette } from "@/components/seasons/season-rank-art";
import { SeasonRankBadge } from "@/components/seasons/season-rank-badge";

import { SeasonRewards } from "./season-rewards";

const season: SeasonDto = {
	endsAt: "2027-01-01T00:00:00.000Z",
	frozenAt: null,
	name: "Season 1",
	number: 1,
	players: 0,
	rewardsPaidAt: null,
	startsAt: "2026-12-01T00:00:00.000Z",
	status: "active",
};

const count = (html: string, part: string) => html.split(part).length - 1;

describe("the season engraving", () => {
	test("is on the rewards once, for the badge of every tier", () => {
		const html = renderToStaticMarkup(
			<SeasonRewards mine={null} paid={null} season={season} signedIn={false} />
		);
		expect(count(html, seasonRosette(1))).toBe(1);
		expect(count(html, 'id="season-rewards-rosette"')).toBe(1);
		expect(count(html, 'href="#season-rewards-rosette"')).toBe(
			SEASON_REWARD_TIERS.length
		);
	});

	test("comes with a badge that stands alone", () => {
		const html = renderToStaticMarkup(
			<SeasonRankBadge rank={1} season={season} />
		);
		expect(count(html, seasonRosette(1))).toBe(1);
	});
});
