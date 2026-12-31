import type { CasinoRow } from "@hype/contracts/stats";
import type { ScopedLeaderboard } from "@hype/contracts/stats-regions";
import type { Metadata } from "next";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { ArcadeGameNav } from "@/components/stats/arcade-game-nav";
import { BoardScopeBar } from "@/components/stats/board-scope-bar";
import { CasinoTable } from "@/components/stats/leaderboard-tables";
import {
	loadBoard,
	type ScopeSearchParams,
} from "@/components/stats/load-board";
import { pageMetadata } from "@/lib/seo";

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
	const seo = pageMetadata({
		description:
			"The top 25 Titan players by arcade wins: coinflips, Super Jackpots, safes and lotteries won. Global, by region or country.",
		path: "/leaderboards/arcade",
		title: "Arcade leaderboards",
	});
	// A region or country board keeps its scope in the tab title; the
	// canonical stays the Global board.
	return where ? { ...seo, title: `Arcade leaderboards${where}` } : seo;
}

export default async function ArcadeLeaderboardPage({ searchParams }: Props) {
	const { data, where } = await loadBoard<Board>(API, searchParams);
	return (
		<>
			<JsonLd
				data={breadcrumbList([
					{ name: "Leaderboards", path: "/leaderboards" },
					{ name: "Arcade", path: "/leaderboards/arcade" },
				])}
			/>
			<PageHeader
				description={`The top 25 players by arcade wins${where}: coinflips, jackpots, safes and lotteries.`}
				title="Arcade leaderboards"
			/>
			<ArcadeGameNav />
			<RememberedList choices="region country" name="board-arcade">
				<BoardScopeBar basePath={BASE} scope={data.scope} />
				<CasinoTable rows={data.items} where={where} />
			</RememberedList>
		</>
	);
}
