import type { BountyBoard } from "@hype/contracts/stats";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Credits, Num } from "@/components/core/num";
import { PageHeader } from "@/components/site/page-header";
import {
	HuntersTable,
	RecentClaimsTable,
	WantedTable,
} from "@/components/stats/bounty-tables";
import { StatGrid, StatTile } from "@/components/stats/stat-tile";
import { apiGetPublicForPage } from "@/lib/api";

export const metadata: Metadata = {
	description:
		"Open bounties on Titan players, the best bounty hunters and the latest bounties collected.",
	title: "Bounties",
};

function BoardSection({
	children,
	id,
	title,
}: {
	children: ReactNode;
	id: string;
	title: string;
}) {
	return (
		<section aria-labelledby={id} className="min-w-0">
			<h2
				className="mb-2 font-display font-extrabold text-xl uppercase"
				id={id}
			>
				{title}
			</h2>
			{children}
		</section>
	);
}

export default async function BountiesPage() {
	const board = await apiGetPublicForPage<BountyBoard>(
		"/api/stats/leaderboards/bounties"
	);
	const { totals } = board;
	return (
		<>
			<PageHeader
				description="Put credits on a player's head with !bounty on any server. Whoever kills them collects every open bounty on them."
				title="Bounties"
			/>
			<StatGrid className="mb-6">
				<StatTile
					label="Credits on offer"
					value={<Credits cents={totals.openCents} />}
				/>
				<StatTile
					label="Open bounties"
					value={<Num value={totals.openBounties} />}
				/>
				<StatTile
					label="Players wanted"
					value={<Num value={totals.targets} />}
				/>
				<StatTile
					label="Credits collected"
					value={<Credits cents={totals.claimedCents} />}
				/>
				<StatTile
					label="Bounties collected"
					value={<Num value={totals.claimedBounties} />}
				/>
				<StatTile
					label="Bounty hunters"
					value={<Num value={totals.hunters} />}
				/>
			</StatGrid>
			<div className="grid gap-6 lg:grid-cols-2">
				<BoardSection id="bounties-wanted" title="Most wanted">
					<WantedTable rows={board.wanted} />
				</BoardSection>
				<BoardSection id="bounties-hunters" title="Top hunters">
					<HuntersTable rows={board.hunters} />
				</BoardSection>
			</div>
			<div className="mt-6">
				<BoardSection id="bounties-recent" title="Recently collected">
					<RecentClaimsTable rows={board.recent} />
				</BoardSection>
			</div>
		</>
	);
}
