import type { OverallRow } from "@hype/contracts/stats";
import type { ScopedLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { OverallPodium } from "@/components/leaderboards/podium/board-podiums";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { OverallAroundYou } from "@/components/stats/around-you";
import { boardHref } from "@/components/stats/board-scope";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { OverallTable } from "@/components/stats/leaderboard-tables";
import {
	loadBoard,
	type ScopeSearchParams,
} from "@/components/stats/load-board";
import { YourStanding } from "@/components/stats/your-standing";
import { CAREER_HREF } from "@/config/leaderboard-pages";
import { pageMetadata } from "@/lib/seo";

const BASE = CAREER_HREF;
const API = "/api/stats/leaderboards/overall";
/** Rows on the board, in every scope (Global, a region, a country). */
const ROWS = 25;

type Board = ScopedLeaderboard<OverallRow>;
interface Props {
	searchParams: ScopeSearchParams;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const { where } = await loadBoard<Board>(API, searchParams, {
		limit: ROWS,
	});
	return pageMetadata({
		description: `The top players of all time${where}, by every XP they ever earned.`,
		path: BASE,
		title: `Career leaderboards${where}`,
	});
}

export default async function CareerLeaderboardPage({ searchParams }: Props) {
	const { data, query, where } = await loadBoard<Board>(API, searchParams, {
		limit: ROWS,
	});
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Leaderboards", path: "/leaderboards" },
					{ name: "Career", path: BASE },
				])}
			/>
			<PageHeader
				description={`Top ${ROWS} players by score (XP)${where}. Level, KDR and battle pass progress.`}
				title="Career leaderboards"
			/>
			<RememberedList choices="region country" name="board-overall">
				<BoardScopeBar basePath={BASE} scope={data.scope} />
				<OverallPodium rows={data.items} />
				<YourStanding
					basePath={BASE}
					callbackURL={boardHref(BASE, query)}
					scope={data.scope}
				/>
				<OverallAroundYou query={query} where={where} />
				<OverallTable rows={data.items} where={where} />
			</RememberedList>
		</>
	);
}
