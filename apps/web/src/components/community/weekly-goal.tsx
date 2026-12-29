"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, UsersIcon } from "lucide-react";
import { type CSSProperties, useId } from "react";

import { Num } from "@/components/core/num";
import { timeLeft } from "@/components/seasons/season-look";

import { GoalMeter } from "./goal-meter";
import { percentOf, weeklyQualifyText } from "./logic";
import { useMilestoneToast } from "./milestone-toast";
import { TopContributors } from "./top-contributors";
import type { WeeklyGoalData } from "./types";
import { useNow } from "./use-now";
import "@/community.css";

/** "Your part": the amount, a rubber stamp and what is left to qualify. */
function YourPart({ goal }: { goal: WeeklyGoalData }) {
	const { you } = goal;
	const text = weeklyQualifyText(you, goal.unit);
	if (!you) {
		return (
			<section className="cg-you" data-state="out">
				<h3 className="font-bold text-base">Your part</h3>
				<p className="mt-2 text-muted-foreground text-sm">{text}</p>
			</section>
		);
	}
	const toQualify = you.amount + Math.max(0, you.needed);
	return (
		<section className="cg-you" data-state={you.qualifies ? "in" : "short"}>
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<h3 className="font-bold text-base">Your part</h3>
					<p className="cg-you-amount">
						<Num value={Math.floor(you.amount)} />
						<span className="cg-you-unit"> {goal.unit}</span>
					</p>
				</div>
				<span className="cg-stamp" data-state={you.qualifies ? "in" : "short"}>
					{you.qualifies ? "Qualified" : "Not yet"}
				</span>
			</div>
			{you.qualifies ? null : (
				<div
					aria-hidden="true"
					className="cg-you-bar"
					style={
						{
							"--cg-you": `${toQualify > 0 ? (you.amount / toQualify) * 100 : 0}%`,
						} as CSSProperties
					}
				/>
			)}
			<p className="mt-2 font-medium text-sm">{text}</p>
		</section>
	);
}

/**
 * The weekly community goal: the objective, the community's total, the big
 * meter with its milestones, the countdown and player count, your part and
 * the top 10. Styles: `.cg-weekly` in community.css.
 */
export function WeeklyGoal({
	goal,
	className,
}: {
	goal: WeeklyGoalData;
	className?: string;
}) {
	const now = useNow();
	const left = timeLeft(goal.endsAt, now);
	const percent = percentOf(goal.current, goal.goal);
	const titleId = useId();
	useMilestoneToast(goal.milestones, "Weekly goal");
	return (
		<section aria-labelledby={titleId} className={cn("cg-weekly", className)}>
			<header className="flex flex-wrap items-start justify-between gap-3">
				<div className="min-w-0 space-y-1.5">
					<p className="cg-kicker">
						<span className="cg-kicker-chip">This week</span>
						Community goal
					</p>
					<h2 className="cg-title" id={titleId}>
						{goal.title}
					</h2>
					<p className="font-medium text-muted-foreground">{goal.objective}</p>
				</div>
				<p className="cg-pill" suppressHydrationWarning>
					<ClockIcon aria-hidden="true" className="size-4" />
					{left ? `Resets in ${left}` : "Week over"}
				</p>
			</header>

			<GoalMeter
				caption={
					<p className="cg-total">
						<b>
							<Num value={goal.current} />
						</b>
						<span className="text-muted-foreground">
							{" "}
							/ <Num value={goal.goal} /> {goal.unit}
						</span>
					</p>
				}
				className="mt-6"
				label={`${goal.title}: community progress`}
				milestones={goal.milestones}
				percent={percent}
			/>

			<p className="mt-4 inline-flex items-center gap-2 font-semibold text-sm">
				<UsersIcon
					aria-hidden="true"
					className="size-4 text-muted-foreground"
				/>
				<Num value={goal.players} />{" "}
				{goal.players === 1 ? "player helped" : "players helped"}
			</p>

			<div className="mt-5 grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start">
				<YourPart goal={goal} />
				<TopContributors top={goal.top} unit={goal.unit} />
			</div>
		</section>
	);
}
