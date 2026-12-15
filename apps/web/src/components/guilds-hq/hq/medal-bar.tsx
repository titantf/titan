import {
	BAR_MAX_PERCENT,
	MEDAL_MARKS,
	MEDALS,
	medalFor,
	percentOf,
} from "@hype/contracts/guilds-rules";
import { cn } from "@hype/ui/lib/utils";
import { MedalDisc } from "../parts";
import { amount, MEDAL_NAMES } from "../words";

const at = (percent: number): string =>
	`${(Math.min(percent, BAR_MAX_PERCENT) / BAR_MAX_PERCENT) * 100}%`;

/**
 * The shared bar of a contract, drawn to gold: bronze sits at 50% of the
 * goal, silver at the goal, gold at 150%. A medal is a full disc once it is
 * reached and a dashed ring before. `marker` puts a small flag under the bar
 * (the choice dialog shows where the guild ended last week).
 */
export function MedalBar({
	className,
	goal,
	marker,
	progress,
	unit,
}: {
	className?: string;
	goal: number;
	marker?: { label: string; value: number };
	progress: number;
	unit: string;
}) {
	const reached = medalFor(progress, goal);
	const reachedIndex = reached ? MEDALS.indexOf(reached) : -1;
	const text = `${amount(progress)} of ${amount(goal)} ${unit}${
		reached ? `, ${MEDAL_NAMES[reached]} reached` : ""
	}`;
	return (
		// The discs hang half over each end of the bar, so it is inset a little.
		<div className={cn("pr-2.5", className)}>
			<div className="relative h-6">
				{MEDALS.map((medal, index) => (
					<span
						className="absolute bottom-0.5 -translate-x-1/2"
						key={medal}
						style={{ left: at(MEDAL_MARKS[medal]) }}
					>
						<MedalDisc medal={medal} reached={index <= reachedIndex} />
					</span>
				))}
			</div>
			<div
				aria-label={text}
				aria-valuemax={Math.round((goal * BAR_MAX_PERCENT) / 100)}
				aria-valuemin={0}
				aria-valuenow={Math.min(
					progress,
					Math.round((goal * BAR_MAX_PERCENT) / 100)
				)}
				className="relative h-3.5 overflow-hidden rounded-[4px] bg-tint-strong"
				role="progressbar"
			>
				<div
					className="h-full rounded-[4px] bg-(--guild) transition-[width] duration-500 ease-out motion-reduce:transition-none"
					style={{ width: at(percentOf(progress, goal)) }}
				/>
				{MEDALS.slice(0, 2).map((medal) => (
					<span
						aria-hidden="true"
						className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-card"
						key={medal}
						style={{ left: at(MEDAL_MARKS[medal]) }}
					/>
				))}
				{marker ? (
					<span
						aria-hidden="true"
						className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-foreground"
						style={{ left: at(percentOf(marker.value, goal)) }}
					/>
				) : null}
			</div>
			<div aria-hidden="true" className="relative mt-1 h-4">
				{MEDALS.map((medal) => (
					<span
						className="absolute -translate-x-1/2 text-[11px] text-muted-foreground tabular-nums leading-4"
						key={medal}
						style={{ left: at(MEDAL_MARKS[medal]) }}
					>
						{amount(Math.ceil((goal * MEDAL_MARKS[medal]) / 100))}
					</span>
				))}
			</div>
			{marker ? (
				<div aria-hidden="true" className="relative mt-0.5 h-4">
					<span
						className="absolute top-0 -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-1 font-semibold text-[10px] text-background leading-4"
						style={{ left: at(percentOf(marker.value, goal)) }}
					>
						{marker.label}
					</span>
				</div>
			) : null}
		</div>
	);
}
