import type { SeasonDto, SeasonStandingDto } from "@hype/contracts/progression";
import {
	type SeasonRankDto,
	type SeasonRewardTier,
	seasonRewardTier,
} from "@hype/contracts/season-rewards";

/**
 * Where the viewer stands on their reward tier: `now` while the season runs,
 * `final` once it has ended and the rewards are not paid out yet, `paid` after.
 */
export type PlaceMark = "final" | "now" | "paid";

/**
 * The reward tier to mark as the viewer's on the Seasons page, and how. Null
 * without a place in the paid top, and for a season paid out without them.
 */
export function placeMark(
	season: Pick<SeasonDto, "rewardsPaidAt" | "status">,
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
	if (season.status !== "frozen") {
		return { mark: "now", tier };
	}
	return season.rewardsPaidAt ? null : { mark: "final", tier };
}
