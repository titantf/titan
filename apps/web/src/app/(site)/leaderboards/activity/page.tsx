import type { ScopedActivityLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { ActivityTable } from "@/components/stats/leaderboard-tables";
import type { ScopeSearchParams } from "@/components/stats/load-board";
import { loadBoard } from "@/components/stats/load-board";

const BASE = "/leaderboards/activity";
const API = "/api/stats/leaderboards/activity";

interface Props {
	searchParams: ScopeSearchParams;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const { where } = await loadBoard<ScopedActivityLeaderboard>(
		API,
		searchParams
	);
	return {
		description: `The most active members of the community${where}.`,
		title: `Activity Leaderboards${where}`,
	};
}

export default async function ActivityLeaderboardPage({ searchParams }: Props) {
	const { data, where } = await loadBoard<ScopedActivityLeaderboard>(
		API,
		searchParams
	);
	return (
		<>
			<PageHeader
				description={`Top 25${where} by posts + threads. Score = posts×10 + comments + subscriptions×0.2 + likes received×5/2.5 + likes given×2/1 + threads×20 + thread comments + threads subscribed×2 + reactions given×0.4 + thread-comment likes given×2 + reactions received×0.2 + thread-comment likes received×0.1.`}
				title="Activity Leaderboards"
			/>
			<BoardScopeBar basePath={BASE} scope={data.scope} />
			<ActivityTable rows={data.items} where={where} />
		</>
	);
}
