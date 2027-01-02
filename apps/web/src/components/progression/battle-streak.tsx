import {
	type BattleStreak,
	ROBOTS_PER_KILL,
} from "@hype/contracts/progression";
import { type StepState, shareOf } from "@hype/contracts/steps";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CountStepper } from "@/components/steps/stepper";
import { Timeline, type TimelineStop } from "@/components/steps/timeline";

import { Section } from "./section";

/** The first day that pays the most, as each day after it does. */
const TOP_DAY = 7;

/** The days of the streak. Today fills with its minutes and its kills. */
function streakStops(streak: BattleStreak): TimelineStop[] {
	const { days, doneToday, maxGems, minKills, minMinutes } = streak;
	const today = Math.min(doneToday ? days : days + 1, TOP_DAY);
	return Array.from({ length: TOP_DAY }, (_, i) => {
		const day = i + 1;
		let share = 0;
		let state: StepState = "next";
		if (day < today || (doneToday && day === today)) {
			share = 1;
			state = "done";
		} else if (day === today) {
			share =
				(shareOf(streak.activeMinutes, minMinutes) +
					shareOf(streak.kills, minKills)) /
				2;
			state = "current";
		}
		return {
			id: String(day),
			over: `Day ${day}${day === TOP_DAY ? "+" : ""}`,
			reached: false,
			share,
			state,
			under: (
				<CurrencyAmount amount={(maxGems * day) / TOP_DAY} currency="gems" />
			),
		};
	});
}

/**
 * Days in a row with enough play and kills on our servers (#151): what each day
 * pays, and what today still needs. The gems are added in game when the day
 * counts, so there is nothing to claim here.
 */
export function BattleStreakCard({ streak }: { streak: BattleStreak }) {
	const { days, minKills, minMinutes } = streak;
	return (
		<Section
			action={
				<span className="font-medium text-sm tabular-nums">
					{days > 0 ? `Day ${days}` : "No streak yet"}
				</span>
			}
			description={`Play ${minMinutes} minutes and get ${minKills} kills on titan.tf servers on days in a row. In MvM, ${ROBOTS_PER_KILL} robots count as one kill. Miss a day and it starts again at day 1. Days change at 00:00 UTC. AFK time, other bots and idle servers do not count.`}
			title="Battle streak"
		>
			<Timeline
				className="px-3 [--tl-min:4rem]"
				label="Days of the streak"
				noun="Day"
				stops={streakStops(streak)}
			/>
			<p className="px-3 pt-2 text-muted-foreground text-xs">
				{streak.doneToday
					? "Today is done. The gems were added in game."
					: "The gems of a day are added while you play."}
			</p>
			<ul className="divide-y">
				<Goal
					goal={minMinutes}
					label={`Play ${minMinutes} minutes today`}
					unit="min"
					value={streak.activeMinutes}
				/>
				<Goal
					goal={minKills}
					label={`Get ${minKills} kills today`}
					unit="kills"
					value={streak.kills}
				/>
			</ul>
		</Section>
	);
}

/** One minimum of the day with its bar; stops at the goal. */
function Goal({
	goal,
	label,
	unit,
	value,
}: {
	goal: number;
	label: string;
	unit: string;
	value: number;
}) {
	const reached = Math.min(value, goal);
	return (
		<li className="space-y-2 px-3 py-2.5 text-sm">
			<span>{label}</span>
			<div className="flex items-center gap-2">
				<CountStepper
					className="flex-1"
					label={label}
					max={goal}
					value={reached}
				/>
				<span className="w-20 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
					{reached} / {goal} {unit}
				</span>
			</div>
		</li>
	);
}
