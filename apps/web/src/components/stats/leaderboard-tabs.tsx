import { SubNav } from "@/components/site/sub-nav";
import { SCOPE_PARAMS } from "@/components/stats/board-scope";
import { leaderboardTabItems } from "@/components/stats/leaderboard-nav";
import { getFeatureSwitches } from "@/lib/feature-switches";

/** The leaderboards' tabs (server component), for the API's switches. */
export async function LeaderboardTabs() {
	const items = leaderboardTabItems(await getFeatureSwitches());
	return <SubNav items={items} keepQuery={SCOPE_PARAMS} scroll={false} />;
}
