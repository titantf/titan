"use client";

// The rank badges show nothing until the player's seasons answer, and most
// players have none: the medal art loads as its own chunk then, not with the
// profile's first load. With the answer from the server (`initial`) they are
// in the page's first HTML, so the name's row does not grow later.

import type { PlayerSeasonsResponse } from "@hype/contracts/progression";
import dynamic from "next/dynamic";
import { optionalPart } from "@/lib/optional-part";

import { useSeasonRanks } from "./season-ranks-read";

const SeasonRankBadges = dynamic(
	() =>
		optionalPart(
			import("./season-rank-badges").then((m) => m.SeasonRankBadges)
		),
	{ loading: () => null }
);

export function SeasonRankBadgesLazy({
	badgeClassName,
	initial,
	steamId,
}: {
	/** The badges' size: smaller in the profile card (#808). */
	badgeClassName?: string;
	/** The player's seasons, when the page read them on the server. */
	initial?: PlayerSeasonsResponse;
	steamId: string;
}) {
	const ranks = useSeasonRanks(steamId, initial);
	return ranks.length > 0 ? (
		<SeasonRankBadges badgeClassName={badgeClassName} ranks={ranks} />
	) : null;
}
