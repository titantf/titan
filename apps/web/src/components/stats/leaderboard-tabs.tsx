import { withoutHeldOff } from "@hype/contracts/feature-switches";

import { SCOPE_PARAMS } from "@/components/stats/board-scope";
import { LeaderboardBar } from "@/components/stats/leaderboard-bar";
import { LEADERBOARD_NAV } from "@/components/stats/leaderboard-nav";
import { getFeatureSwitches } from "@/lib/feature-switches";

/** The leaderboards' tabs, less a board a switch holds off (server component). */
export async function LeaderboardTabs() {
	const items = withoutHeldOff(LEADERBOARD_NAV, await getFeatureSwitches());
	return <LeaderboardBar items={items} keepQuery={SCOPE_PARAMS} />;
}
