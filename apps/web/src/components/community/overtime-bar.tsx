import {
	type CommunityOvertime,
	nextOvertimeStage,
	overtimeNextText,
	overtimePercent,
} from "@hype/contracts/community-overtime";
import { fullNumber } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import { TimerIcon } from "lucide-react";

import { Num } from "@/components/core/num";

/** What the viewer's own points in Overtime mean for them. */
export const ownOvertimeText = (points: number): string =>
	points > 0
		? `${fullNumber(points)} ${points === 1 ? "point" : "points"} from you in Overtime. You get every stage that is reached.`
		: "No points from you in Overtime yet. One point is enough to get every stage that is reached.";

/**
 * The Overtime bar of a community contract (#1970): the points after the goal,
 * a notch for each stage, what the next one gives, and the viewer's own part.
 * The one bar for the contract's page, the home card and the Play page.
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
	const percent = overtimePercent(overtime);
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
				aria-valuenow={Math.floor(percent)}
				aria-valuetext={`${fullNumber(points)} ${points === 1 ? "point" : "points"}. ${nextText}`}
				className="relative h-3 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<span
					className="block h-full rounded-full bg-brand transition-[width] duration-500 motion-reduce:transition-none"
					style={{ width: `${percent}%` }}
				/>
				{stages.slice(0, -1).map((stage) => (
					<span
						className="absolute inset-y-0 w-0.5 bg-card"
						key={stage.stage}
						style={{ left: `${(stage.points / last) * 100}%` }}
					/>
				))}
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
