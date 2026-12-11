import type { CasinoRow } from "@hype/contracts/stats";
import type { ScopedLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { CasinoTable } from "@/components/stats/leaderboard-tables";
import type { ScopeSearchParams } from "@/components/stats/load-board";
import { loadBoard } from "@/components/stats/load-board";

const BASE = "/leaderboards/arcade";
const API = "/api/stats/leaderboards/casino";

type Board = ScopedLeaderboard<CasinoRow>;
interface Props {
	searchParams: ScopeSearchParams;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const { where } = await loadBoard<Board>(API, searchParams);
	return {
		description: `Coinflip, jackpot, safe and lottery records of the top players${where}.`,
		title: `Arcade Leaderboards${where}`,
	};
}

export default async function ArcadeLeaderboardPage({ searchParams }: Props) {
	const { data, where } = await loadBoard<Board>(API, searchParams);
	return (
		<>
			<PageHeader
				description={`Arcade records of the top 25 players by score${where}.`}
				title="Arcade Leaderboards"
			/>
			<BoardScopeBar basePath={BASE} scope={data.scope} />
			<CasinoTable rows={data.items} where={where} />
		</>
	);
}
