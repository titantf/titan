import type { OverallRow } from "@hype/contracts/stats";
import type { ScopedLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { boardHref } from "@/components/stats/board-scope";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import {
	COUPLES_TAB,
	CouplesBoard,
	couplesMetadata,
} from "@/components/stats/couples-board";
import { OverallTable } from "@/components/stats/leaderboard-tables";
import {
	loadBoard,
	type ScopeSearchParams,
} from "@/components/stats/load-board";
import { YourStanding } from "@/components/stats/your-standing";
import { type PageSearchParams, paramOf } from "@/lib/search-query";

const BASE = "/leaderboards";
const API = "/api/stats/leaderboards/overall";
/** Rows on the board, in every scope (Global, a region, a country). */
const ROWS = 25;

type Board = ScopedLeaderboard<OverallRow>;
interface Props {
	searchParams: Promise<PageSearchParams>;
}

/** `?tab=couples` opens the Couples tab (the old /couples page). */
const isCouples = (params: PageSearchParams) =>
	paramOf(params, "tab") === COUPLES_TAB;

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	if (isCouples(await searchParams)) {
		return couplesMetadata;
	}
	const { where } = await loadBoard<Board>(
		API,
		searchParams as ScopeSearchParams,
		{ limit: ROWS }
	);
	return {
		description: `Meet the top players${where}.`,
		title: `Leaderboards${where}`,
	};
}

export default async function LeaderboardsPage({ searchParams }: Props) {
	const params = await searchParams;
	if (isCouples(params)) {
		return <CouplesBoard params={params} />;
	}
	const { data, query, where } = await loadBoard<Board>(
		API,
		searchParams as ScopeSearchParams,
		{ limit: ROWS }
	);
	return (
		<>
			<PageHeader
				description={`Top ${ROWS} players by score (XP)${where}. Level, KDR and battle pass progress.`}
				title="Leaderboards"
			/>
			<BoardScopeBar basePath={BASE} scope={data.scope} />
			<YourStanding
				basePath={BASE}
				callbackURL={boardHref(BASE, query)}
				scope={data.scope}
			/>
			<OverallTable rows={data.items} where={where} />
		</>
	);
}
