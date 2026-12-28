import type { MissionRunList } from "@hype/contracts/mission-runs";
import type { Metadata } from "next";

import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { MissionPages } from "@/components/stats/mission-pages";
import { MissionRunFilters } from "@/components/stats/mission-run-filters";
import { MissionRunItems } from "@/components/stats/mission-run-list";
import {
	MISSION_RUNS_PATH,
	missionRunsHref,
	missionRunsQuery,
	missionRunsView,
} from "@/components/stats/mission-runs";
import { PageLinks } from "@/components/support/page-links";
import { apiGetPublicForPage } from "@/lib/api";
import type { PageSearchParams } from "@/lib/search-query";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Every finished MvM run on Titan: find one by player, mission, map, difficulty, team size, server or class, and open it for its waves and its players.",
	path: MISSION_RUNS_PATH,
	title: "MvM runs",
});

/** Every finished run, to search (#1893). */
export default async function MissionRunsPage({
	searchParams,
}: {
	searchParams: Promise<PageSearchParams>;
}) {
	const view = missionRunsView(await searchParams);
	const { items, maps, missions, page, pages, servers, teams, total } =
		await apiGetPublicForPage<MissionRunList>(
			"/api/stats/leaderboards/missions/runs",
			missionRunsQuery(view)
		);
	return (
		<>
			<PageHeader
				description="Every finished mission, of every team. Open a run for its waves, who played which class, and what they did."
				title="MvM runs"
			/>
			<MissionPages shown="runs" />
			<RememberedList
				choices="sort map mission tier mode team server class invalid"
				name="board-mission-runs"
				notKept="mission sort=fastest"
			>
				<div className="mb-4 space-y-2">
					<MissionRunFilters
						maps={maps}
						missions={missions}
						servers={servers}
						teams={teams}
						view={view}
					/>
					<SearchSummary
						clearHref={missionRunsHref({ ...view, page: 1, q: "" })}
						count={total}
						noun={["run", "runs"]}
						query={view.q}
					/>
				</div>
				{items.length === 0 ? (
					<NoMatches clearHref={MISSION_RUNS_PATH} query={view.q} what="runs" />
				) : (
					<div className="space-y-4">
						<MissionRunItems runs={items} />
						<PageLinks
							page={page}
							pages={pages}
							pathname={MISSION_RUNS_PATH}
							query={missionRunsQuery({ ...view, page: 1 })}
						/>
					</div>
				)}
			</RememberedList>
		</>
	);
}
