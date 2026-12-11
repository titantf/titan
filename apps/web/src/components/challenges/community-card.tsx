import { Badge } from "@hype/ui/components/badge";
import { UsersIcon } from "lucide-react";

import { SloshGauge } from "@/components/core/micro/slosh-gauge";
import { RelativeTime } from "@/components/site/relative-time";
import { formatNumber } from "@/lib/format";

import type { CommunityOverview } from "./types";
import { UserChip } from "./user-chip";

/** Weekly community challenge: goal, progress, participants and history. */
export function CommunityCard({ data }: { data: CommunityOverview }) {
	const week = data.current;
	return (
		<section className="bg-card rounded-xl border p-4">
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="space-y-1">
					<p className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
						Community challenge{week ? ` · Week ${week.week}` : ""}
					</p>
					<h2 className="text-lg font-semibold">
						{week ? week.challengeName : "No community challenge this week"}
					</h2>
					{week ? (
						<p className="text-muted-foreground text-xs">
							{week.status === "completed" ? (
								<>
									<RelativeTime
										date={week.completedAt ?? week.expiresAt}
										prefix="Completed"
									/>
									. Every contributor received a Legendary chest.
								</>
							) : (
								<>
									<RelativeTime date={week.expiresAt} prefix="Ends" />. Everyone
									who contributes earns a Legendary chest when the goal is
									reached.
								</>
							)}
						</p>
					) : null}
				</div>
				{week ? (
					<Badge variant={week.status === "completed" ? "default" : "outline"}>
						{week.status === "completed" ? "Completed" : "In progress"}
					</Badge>
				) : null}
			</div>
			{week ? (
				<div className="mt-4 space-y-3">
					<div className="flex items-center justify-between text-xs tabular-nums">
						<span>
							<span className="font-semibold">
								{formatNumber(week.progress)}
							</span>{" "}
							<span className="text-muted-foreground">
								/ {formatNumber(week.goal)}
							</span>
						</span>
						<span className="text-muted-foreground inline-flex items-center gap-1">
							<UsersIcon className="size-3" /> {formatNumber(week.participants)}
						</span>
					</div>
					{/* Liquid fill: pours in, waves at its edge, settles. */}
					<SloshGauge label="Community goal" value={week.percent} />
					{week.topContributors.length > 0 ? (
						<div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
							{week.topContributors.slice(0, 5).map((t, i) => (
								<span
									className="inline-flex items-center gap-1.5"
									key={t.user?.userId ?? i}
								>
									<UserChip user={t.user} />
									<span className="text-muted-foreground tabular-nums">
										{formatNumber(t.points)}
									</span>
								</span>
							))}
						</div>
					) : null}
				</div>
			) : null}
			{data.recent.length > 1 ? (
				<ol className="mt-4 grid grid-cols-2 gap-2 border-t pt-3 sm:grid-cols-4">
					{data.recent.slice(0, 8).map((w) => (
						<li className="min-w-0 text-xs" key={w.id}>
							<p className="text-muted-foreground">Week {w.week}</p>
							<p className="truncate">{w.challengeName}</p>
							<p className="text-muted-foreground tabular-nums">
								{w.status === "completed"
									? "Completed"
									: `${Math.floor(w.percent)}%`}
							</p>
						</li>
					))}
				</ol>
			) : null}
		</section>
	);
}
