import type { SeasonStandingDto } from "@hype/contracts/progression";
import {
	type SeasonRankDto,
	type SeasonRewardTier,
	seasonRewardTier,
} from "@hype/contracts/season-rewards";

import type { SeasonState } from "./season-state";

/**
 * Where the viewer stands on their reward tier: `now` while the season runs,
 * `counting` once it is over and its last XP still comes in, `final` when the
 * standings are frozen and the rewards are not paid out yet, `paid` after.
 */
export type PlaceMark = "counting" | "final" | "now" | "paid";

/**
 * The reward tier to mark as the viewer's on the Seasons page, and how. Null
 * without a place in the paid top, and for a season paid out without them.
 */
export function placeMark(
	{
		rewardsPaidAt,
		state,
	}: { rewardsPaidAt: string | null; state: SeasonState },
	mine: Pick<SeasonStandingDto, "rank"> | null,
	paid: Pick<SeasonRankDto, "rank"> | null
): { mark: PlaceMark; tier: SeasonRewardTier } | null {
	const place = paid ?? mine;
	const tier = place ? seasonRewardTier(place.rank) : null;
	if (!tier) {
		return null;
	}
	if (paid) {
		return { mark: "paid", tier };
	}
	if (state !== "final") {
		return { mark: state === "running" ? "now" : "counting", tier };
	}
	return rewardsPaidAt ? null : { mark: "final", tier };
}
