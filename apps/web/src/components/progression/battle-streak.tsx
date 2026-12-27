import {
	type BattleStreak,
	ROBOTS_PER_KILL,
} from "@hype/contracts/progression";
import { Badge } from "@hype/ui/components/badge";
import { Progress } from "@hype/ui/components/progress";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { GemsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";

import { Section } from "./section";

/**
 * Days in a row with enough play and kills on our servers (#151): what today
 * still needs, and what it pays. The gems are added in game when the day
 * counts, so there is nothing to claim here.
 */
export function BattleStreakCard({ streak }: { streak: BattleStreak }) {
	const { days, doneToday, gems, maxGems, minKills, minMinutes } = streak;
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
				<li className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
					<span className="flex min-w-0 flex-col">
						<span>
							{doneToday ? "Today is done" : `Reward for day ${days + 1}`}
						</span>
						<span className="text-muted-foreground text-xs">
							Added while you play. It grows each day, up to{" "}
							<CurrencyAmount amount={maxGems} currency="gems" /> a day.
						</span>
					</span>
					<Badge
						className="font-mono"
						variant={doneToday ? "default" : "outline"}
					>
						<GemsIcon aria-hidden="true" />
						<Num value={gems} />
						<span className="sr-only">gems</span>
					</Badge>
				</li>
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
				<Progress
					aria-label={label}
					className="flex-1"
					value={Math.round((reached / goal) * 100)}
				/>
				<span className="w-20 shrink-0 text-right text-muted-foreground text-xs tabular-nums">
					{reached} / {goal} {unit}
				</span>
			</div>
		</li>
	);
}
