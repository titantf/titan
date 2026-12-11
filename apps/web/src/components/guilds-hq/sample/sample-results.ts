// Last week's recap for the sample guild: a good week, with one contract
// where the viewer stayed under the minimum (so that case is on screen too).

import { MEDALS, medalFor, qualifies } from "@hype/contracts/guilds-rules";
import { weekNumber, weekStart } from "@hype/contracts/guilds-week";
import type { Medal, RewardLine, WeekResults } from "../types";
import { terms } from "./sample-contracts";
import { flagByTag, MY_TAG, samplePlayer, sampleSeats } from "./sample-guilds";

const iso = (ms: number): string => new Date(ms).toISOString();

/** [template, the guild's progress as a share of the goal, the viewer's part]. */
const LAST_WEEK = [
	["wins", 1.52, 44],
	["damage", 1.08, 212_000],
	["payload", 0.63, 600],
] as const;

const SIZE = 23;

function rewardLines(): RewardLine[] {
	return LAST_WEEK.map(([key, share, mine]) => {
		const t = terms(key, SIZE);
		const medal = medalFor(Math.round(t.goal * share), t.goal);
		const reached: Medal[] = medal
			? MEDALS.slice(0, MEDALS.indexOf(medal) + 1)
			: [];
		return {
			battlepassXp: reached.reduce((s, m) => s + t.rewards[m].battlepassXp, 0),
			credits: reached.reduce((s, m) => s + t.rewards[m].credits, 0),
			earned: qualifies(mine, t.goal),
			id: t.id,
			medal,
			mine,
			minimum: t.minimum,
			title: t.title,
			unit: t.unit,
		};
	});
}

export function sampleResults(realNow: number): WeekResults {
	const monday = weekStart(realNow);
	return {
		claimed: false,
		guild: {
			...flagByTag(MY_TAG),
			joinMode: "request",
			memberCount: SIZE,
			seats: sampleSeats(SIZE),
			xp: 21_550,
		},
		guildXp: {
			// Gold 1,000 + silver 500 + bronze 150 + rival 500 + third place 500.
			gained: 2650,
			xpAfter: 21_550,
			xpBefore: 18_900,
		},
		mvp: { isViewer: false, player: samplePlayer(1), points: 9870 },
		placement: { lastWeek: 7, of: 24, position: 3 },
		rewards: rewardLines(),
		rival: {
			guild: flagByTag("STUB"),
			ourScore: 58_210,
			theirScore: 51_300,
		},
		score: 58_210,
		trophies: [
			{
				id: "r-week",
				kind: "week-3",
				label: `Week ${weekNumber(monday - 1)}`,
				note: "3rd of 24",
				wonAt: iso(monday),
			},
			{
				id: "r-rival",
				kind: "rival-cup",
				label: `Week ${weekNumber(monday - 1)}`,
				note: "beat [STUB]",
				wonAt: iso(monday),
			},
			{
				id: "r-gold",
				kind: "gold-contract",
				label: `Week ${weekNumber(monday - 1)}`,
				note: "Hold the Line",
				wonAt: iso(monday),
			},
		],
		week: { endsAt: iso(monday), number: weekNumber(monday - 1) },
		you: { counted: true, placeInGuild: 6, points: 5240 },
	};
}
