import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import { WEEK_MS, weekNumber } from "@hype/contracts/guilds-week";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { formatDayUtc } from "@/lib/format";

import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { MedalBar } from "../hq/medal-bar";
import { guildVars, Panel } from "../parts";
import { amount, MEDAL_NAMES } from "../words";
import { ContractContributors } from "./picked-contracts";

/**
 * /guilds/[tag]/results: last week's guild contracts, frozen when the week
 * closed: each pick's final bar, whether it was completed, the medal, the
 * best contributors.
 */
export function LastWeekResults({
	color,
	hqHref,
	links,
	members,
	name,
	results,
}: {
	color: string;
	hqHref: string;
	links: GuildLinks;
	members: number;
	name: string;
	results: GuildContractLastWeek;
}) {
	const start = new Date(results.weekStart).getTime();
	// The last day of the week (Sunday), not the Monday it ends on.
	const lastDay = start + WEEK_MS - 1;
	const completed = results.contracts.filter((c) => c.completed).length;
	return (
		<PageContainer className="space-y-6">
			<GuildsNav current="results" links={links} />
			<PageHeader
				actions={
					<Button
						nativeButton={false}
						render={<Link href={hqHref as Route} />}
						size="sm"
						variant="outline"
					>
						Back to the HQ
					</Button>
				}
				description={`${name} · week ${weekNumber(start)}, ${formatDayUtc(start)} to ${formatDayUtc(lastDay)} (UTC)`}
				title="Last week"
			/>
			<div className="space-y-4" style={guildVars(color)}>
				{results.contracts.length === 0 ? (
					<p className="rounded-2xl bg-card p-4 text-sm">
						{name} picked no guild contracts last week.
					</p>
				) : (
					<>
						<p className="text-muted-foreground text-sm">
							{completed} of {results.contracts.length} picked{" "}
							{results.contracts.length === 1 ? "contract" : "contracts"}{" "}
							completed.
						</p>
						{results.contracts.map((contract) => (
							<Panel
								aside={
									contract.completed
										? `Completed${contract.medal ? ` · ${MEDAL_NAMES[contract.medal]}` : ""}`
										: `Not completed${contract.medal ? ` · ${MEDAL_NAMES[contract.medal]} reached` : ""}`
								}
								key={contract.contractId}
								title={contract.name}
							>
								<div className="space-y-3">
									<MedalBar
										goal={contract.goal}
										progress={contract.progress}
										unit="points"
									/>
									<p className="text-muted-foreground text-xs tabular-nums">
										{amount(contract.progress)} of {amount(contract.goal)}{" "}
										points · {contract.qualified} met the minimum of{" "}
										{amount(contract.minimum)}
									</p>
									<ContractContributors contract={contract} members={members} />
								</div>
							</Panel>
						))}
					</>
				)}
			</div>
		</PageContainer>
	);
}
