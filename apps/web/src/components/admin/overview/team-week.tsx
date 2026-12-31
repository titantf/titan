import type { OverviewTeamMember } from "@hype/contracts/admin-overview";
import { fullNumber } from "@hype/contracts/number-format";
import Link from "next/link";

import { Person } from "@/components/admin/kit/person";
import { Panel, PanelTitle } from "@/components/admin/kit/surface";
import { StaffLevelBadge } from "@/components/progression/staff-level-badge";

/** The Team levels page (staff XP, levels and ranks). */
const TEAM_PAGE = "/admin/admin-xp";

/**
 * "Team levels this week": the five staff who gained the most Team levels XP
 * in the last 7 days, with their level.
 */
export function TeamWeek({ members }: { members: OverviewTeamMember[] }) {
	return (
		<Panel>
			<PanelTitle
				actions={
					<Link
						className="text-muted-foreground text-sm hover:text-foreground"
						href={TEAM_PAGE}
					>
						Team page
					</Link>
				}
				hint="Most XP gained, last 7 days"
				title="Team levels this week"
			/>
			{members.length === 0 ? (
				<p className="mt-3 text-muted-foreground text-sm">
					No Team levels XP was gained in the last 7 days.
				</p>
			) : (
				<ol className="mt-3 space-y-3">
					{members.map((m) => (
						<li className="flex items-center gap-3" key={m.userId}>
							<Person
								avatar={m.avatar}
								className="max-w-none flex-1"
								fullName
								id={m.userId}
								name={m.name}
								steamId={m.steamId}
								sub={
									<span className="inline-flex items-center gap-1">
										<StaffLevelBadge
											decorative
											kind="admin"
											level={m.level}
											rank={m.rank}
											size={14}
										/>
										Level {fullNumber(m.level)}
									</span>
								}
							/>
							<span className="shrink-0 text-right font-medium text-sm text-success tabular-nums">
								+{fullNumber(m.xpGained)}{" "}
								<span className="text-muted-foreground text-xs">XP</span>
							</span>
						</li>
					))}
				</ol>
			)}
		</Panel>
	);
}
