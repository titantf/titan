import {
	type CommunityOvertime,
	nextOvertimeStage,
	overtimeNextText,
	overtimePercent,
	overtimeStagesReached,
} from "@hype/contracts/community-overtime";
import { fullNumber } from "@hype/contracts/number-format";
import { levelsAt, tierSegments } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { TimerIcon } from "lucide-react";

import { Num } from "@/components/core/num";
import { Stepper } from "@/components/steps/stepper";

/** What the viewer's own points in Overtime mean for them. */
export const ownOvertimeText = (points: number): string =>
	points > 0
		? `${fullNumber(points)} ${points === 1 ? "point" : "points"} from you in Overtime. You get every stage that is reached.`
		: "No points from you in Overtime yet. One point is enough to get every stage that is reached.";

/**
 * Overtime of a community contract (#1970): a node for each stage with the line
 * filled by the points after the goal, what the next stage gives, and the
 * viewer's own part. The one for the contract's page, the home card and the
 * Play page.
 */
export function OvertimeBar({
	className,
	left,
	overtime,
	yours,
}: {
	className?: string;
	/** Time left, such as "5d 3h"; null when it is over or not known yet. */
	left: string | null;
	overtime: CommunityOvertime;
	/** The viewer's Overtime points; leave out when signed out. */
	yours?: number;
}) {
	const { points, stages } = overtime;
	const last = stages.at(-1)?.points ?? 0;
	const next = nextOvertimeStage(overtime);
	const reached = overtimeStagesReached(stages, points);
	const { lead, levels } = levelsAt(
		stages.map((stage) => stage.points),
		points
	);
	const nextText = overtimeNextText(overtime);
	return (
		<div className={cn("space-y-2 rounded-xl bg-tint p-3", className)}>
			<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
				<p className="inline-flex items-center gap-1.5 font-bold text-sm">
					<TimerIcon
						aria-hidden="true"
						className="size-4 shrink-0 text-brand-text"
					/>
					Overtime
				</p>
				{left ? (
					<p
						className="text-muted-foreground text-xs tabular-nums"
						suppressHydrationWarning
					>
						Ends in {left}
					</p>
				) : null}
			</div>
			<div
				aria-label="Overtime"
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={Math.floor(overtimePercent(overtime))}
				aria-valuetext={`${fullNumber(points)} ${points === 1 ? "point" : "points"}. ${nextText}`}
				role="progressbar"
			>
				<Stepper
					lead={lead}
					segments={tierSegments(
						reached,
						stages.length,
						levels[reached - 1]?.share ?? null
					)}
				/>
			</div>
			<p className="text-muted-foreground text-xs tabular-nums">
				<b className="text-foreground">
					<Num value={points} />
				</b>{" "}
				/ <Num value={next?.points ?? last} /> points
			</p>
			<p className="font-medium text-sm">{nextText}</p>
			{yours === undefined ? null : (
				<p className="text-muted-foreground text-xs">
					{ownOvertimeText(yours)}
				</p>
			)}
		</div>
	);
}
