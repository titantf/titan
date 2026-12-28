import type { SeasonLeaderboardRow } from "@hype/contracts/progression";
import type { SeasonBoardStat } from "@hype/contracts/progression-season-stats";

import { SeasonTable } from "@/components/progression/seasons";

/**
 * "Around you" (#156): the signed-in player and the players ranked next to
 * them on the open board, up to 5 above and the rest below. Nothing when they
 * are not on this board.
 */
export function SeasonAround({
	country,
	rows,
	stat,
	viewer,
}: {
	/** A country board (no country column). */
	country: boolean;
	rows: SeasonLeaderboardRow[];
	stat: SeasonBoardStat;
	/** The viewer's SteamID64 (row highlighted). */
	viewer: string;
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<section aria-labelledby="season-around" className="min-w-0 space-y-2">
			<h3 className="font-semibold text-base" id="season-around">
				Around you
			</h3>
			<SeasonTable
				caption="Players ranked around you"
				country={country}
				highlight={viewer}
				name="season-around"
				noun="players around you"
				rows={rows}
				stat={stat}
			/>
		</section>
	);
}
