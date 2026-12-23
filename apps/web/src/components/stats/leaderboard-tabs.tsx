import { withoutHeldOff } from "@hype/contracts/feature-switches";

import { SubNav } from "@/components/site/sub-nav";
import { SCOPE_PARAMS } from "@/components/stats/board-scope";
import { LEADERBOARD_NAV } from "@/components/stats/leaderboard-nav";
import { getFeatureSwitches } from "@/lib/feature-switches";

/** The leaderboards' tabs, less a board a switch holds off (server component). */
export async function LeaderboardTabs() {
	const items = withoutHeldOff(LEADERBOARD_NAV, await getFeatureSwitches());
	return <SubNav items={items} keepQuery={SCOPE_PARAMS} scroll={false} />;
}
