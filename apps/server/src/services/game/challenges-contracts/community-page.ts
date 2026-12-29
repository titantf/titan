// `GET /challenges/community`: what the in-game page of the community goal shows
// on top of the bootstrap section `community` (#198): the reward and the top
// helpers. Names come from the list the website shows, with the same accounts
// left out.
import {
	type CommunityBonus,
	communityBonusHours,
	communityBonusText,
} from "@hype/contracts/community-bonus";
import {
	COMMUNITY_GOAL,
	COMMUNITY_GOAL_REWARD,
	COMMUNITY_REWARD_TOP,
	communityMultiplier,
	multiplyCommunityReward,
	rankByPoints,
} from "@hype/contracts/community-rewards";
import { chestText } from "@hype/contracts/season-rewards";
import { COMMUNITY_PAGE_TOP, type CommunityPage } from "@hype/game-contract";

import { currentCommunityWeek } from "../../challenges/community";
import { cached } from "../../stats/cache";

/** The top list may be this old; every server reads the same answer. */
const PAGE_TTL_MS = 60_000;
/** The rest of the reward, paid by place when the week ends (#1406). */
const BY_PLACE_LINE = `More for places 1 to ${COMMUNITY_REWARD_TOP}`;

/** The part of a community week the page is made of. */
export interface CommunityPageWeek {
	bonus?: CommunityBonus | null;
	id: string;
	rewardMultiplier?: number;
	rewardsByPlace?: boolean;
	topContributors: { points: number; user: { name: string } | null }[];
}

/** "+100% XP, 24 hours": what every server gets too (#335). */
const bonusLine = (bonus: CommunityBonus) =>
	`${communityBonusText(bonus)}, ${communityBonusHours(bonus)}`;

/**
 * One short line per reward: the menu fits 32 characters, the plugin reads
 * three lines. A multiplied week (#148) counts its chests and says "(x1.5)".
 */
function rewardLines(week: CommunityPageWeek): string[] {
	const multiplier = communityMultiplier(week.rewardMultiplier);
	const more = week.rewardsByPlace ? [BY_PLACE_LINE] : [];
	const boost = week.bonus ? [bonusLine(week.bonus)] : [];
	if (multiplier === 1) {
		return [COMMUNITY_GOAL_REWARD, ...more, ...boost];
	}
	const { chests } = multiplyCommunityReward(COMMUNITY_GOAL, multiplier);
	const lines = chests.map(chestText);
	return [
		// The boost takes a line, so the chests share one.
		...(week.bonus ? [lines.join(", ")] : lines),
		...more.map((line) => `${line} (x${multiplier})`),
		...boost,
	];
}

/** The page of `week`. A place keeps its number when the account above it is gone. */
export function communityPageOf(week: CommunityPageWeek | null): CommunityPage {
	if (!week) {
		return { week: null };
	}
	return {
		week: {
			id: week.id,
			rewards: rewardLines(week),
			top: rankByPoints(week.topContributors)
				.slice(0, COMMUNITY_PAGE_TOP)
				.flatMap(({ points, rank, user }) =>
					user && points >= 1
						? [{ name: user.name, points: Math.floor(points), rank }]
						: []
				),
		},
	};
}

export const communityPage = (): Promise<CommunityPage> =>
	cached("game:community-page", PAGE_TTL_MS, async () =>
		communityPageOf(await currentCommunityWeek())
	);
