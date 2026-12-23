// The Team tab (#1251): the one place for Team Contracts. What runs on the
// servers right now, then every contract a server can start and what it pays.
import type { RunningTeamContracts } from "@hype/contracts/team-contracts";
import type { Metadata } from "next";

import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { ZoneHeading } from "@/components/contracts-hub/hub-states";
import { TAB_HREF, TAB_LINE } from "@/components/contracts-hub/hub-tabs";
import { TeamContractsNow } from "@/components/contracts-hub/team-contracts-now";
import { TeamContractsPool } from "@/components/contracts-hub/team-contracts-pool";
import { PageContainer } from "@/components/site/page-header";
import { apiGetPublic } from "@/lib/api";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description: TAB_LINE.team,
	path: TAB_HREF.team,
	title: "Team Contracts",
});

/** What runs right now; the browser reads it itself when this read fails. */
async function running(): Promise<RunningTeamContracts | null> {
	try {
		return await apiGetPublic<RunningTeamContracts>(
			"/api/progression/team-contracts",
			{},
			{ revalidate: 15 }
		);
	} catch {
		return null;
	}
}

export default async function TeamContractsPage() {
	const initial = await running();
	return (
		<PageContainer className="space-y-6">
			<ContractsHeader tab="team" />
			<section aria-labelledby="team-now">
				<ZoneHeading id="team-now" title="Running now" />
				<TeamContractsNow initial={initial} />
			</section>
			<section aria-labelledby="team-pool">
				<ZoneHeading
					id="team-pool"
					note="Everyone who helped the winning team is paid. XP is before boosts."
					title="What can start"
				/>
				<TeamContractsPool />
			</section>
		</PageContainer>
	);
}
