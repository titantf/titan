import type { DodgeballRow } from "@hype/contracts/stats";
import type { ScopedLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { PageHeader } from "@/components/site/page-header";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { DodgeballTable } from "@/components/stats/leaderboard-tables";
import type { ScopeSearchParams } from "@/components/stats/load-board";
import { loadBoard } from "@/components/stats/load-board";

const BASE = "/leaderboards/dodgeball";
const API = "/api/stats/leaderboards/dodgeball";

type Board = ScopedLeaderboard<DodgeballRow>;
interface Props {
	searchParams: ScopeSearchParams;
}

export async function generateMetadata({
	searchParams,
}: Props): Promise<Metadata> {
	const { where } = await loadBoard<Board>(API, searchParams);
	return {
		description: `Dodgeball League skill ratings and rocket speeds${where}.`,
		title: `Dodgeball League${where}`,
	};
}

export default async function DodgeballLeaderboardPage({
	searchParams,
}: Props) {
	const { data, where } = await loadBoard<Board>(API, searchParams);
	return (
		<>
			<PageHeader
				description={`Top 25${where} by season 1 skill rating, with season 2 ratings and highest rocket speeds.`}
				title="Dodgeball League"
			/>
			<BoardScopeBar basePath={BASE} scope={data.scope} />
			<DodgeballTable rows={data.items} where={where} />
		</>
	);
}
