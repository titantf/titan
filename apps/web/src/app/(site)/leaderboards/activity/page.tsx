import type { ScopedActivityLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { activityAbout } from "@/components/stats/activity-about";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { ActivityTable } from "@/components/stats/leaderboard-tables";
import {
	loadBoard,
	type ScopeSearchParams,
} from "@/components/stats/load-board";
import { pageMetadata } from "@/lib/seo";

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
	const seo = pageMetadata({
		description:
			"The most active members of the Titan community: the top 25 by posts, threads, comments, subscriptions and likes, and how many points each one gives. By region too.",
		path: "/leaderboards/activity",
		title: "Activity leaderboards",
	});
	// A region or country board keeps its scope in the tab title; the
	// canonical stays the Global board.
	return where ? { ...seo, title: `Activity leaderboards${where}` } : seo;
}

export default async function ActivityLeaderboardPage({ searchParams }: Props) {
	const { data, where } = await loadBoard<ScopedActivityLeaderboard>(
		API,
		searchParams
	);
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Leaderboards", path: "/leaderboards" },
					{ name: "Activity", path: "/leaderboards/activity" },
				])}
			/>
			<PageHeader
				description={activityAbout(where)}
				title="Activity leaderboards"
			/>
			<RememberedList choices="region country" name="board-activity">
				<BoardScopeBar basePath={BASE} scope={data.scope} />
				<ActivityTable rows={data.items} where={where} />
			</RememberedList>
		</>
	);
}
