import type { RunningTeamContract } from "@hype/contracts/team-contracts";

import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { ZoneHeading } from "@/components/contracts-hub/hub-states";
import { TeamContractsBoard } from "@/components/contracts-hub/team-contracts-board";
import { PageContainer } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

const SAMPLE: RunningTeamContract = {
	connect: "sample-a",
	endsAt: "2026-01-01T12:05:00.000Z",
	goal: "Walk the Civilian to the marker",
	kind: "escort",
	reward: { difficulty: "normal", itemPercent: 25, xp: 1000 },
	server: "A Titan server",
	startedAt: "2026-01-01T12:00:00.000Z",
	team: "red",
};

/**
 * The Team tab while it loads: the real tabs, header and cards drawn from a
 * layout sample, every word hidden behind Skullet's bars.
 */
export default function TeamContractsLoading() {
	return (
		<PageContainer>
			<SampleSkeleton id="team-contracts" label="Loading the Team Contracts">
				<div className="space-y-6">
					<ContractsHeader tab="team" />
					<section>
						<ZoneHeading id="team-now-loading" title="Running now" />
						<TeamContractsBoard
							contracts={[SAMPLE, { ...SAMPLE, connect: "sample-b" }]}
						/>
					</section>
				</div>
			</SampleSkeleton>
		</PageContainer>
	);
}
