import { fullNumber } from "@hype/contracts/number-format";
import { Stepper } from "@hype/site/components/steps/stepper";
import { cn } from "cn";

import type { LiveGoal } from "../lib/live-events";
import {
	atTitle,
	countLabel,
	endsLine,
	goalShown,
	LIVE_PATHS,
} from "../lib/live-events";
import { openSitePage } from "../lib/site-pages";
import { CurrencyText } from "./currency-figure";
import { CHIP, SECONDARY, SHELL, TITLE } from "./live-card-styles";
import { LiveOvertime } from "./live-overtime";
import { LiveReward } from "./live-reward";
import { Picture } from "./picture";

/**
 * 3. Community goal of the Live now row (home-live.tsx): this week's challenge, everyone's progress, the reward,
 * the top contributors and Open goal.
 */
export function GoalCard({
	goal,
	now,
	zone,
}: {
	goal: LiveGoal;
	now: number;
	zone: string;
}) {
	const shown = goalShown(goal.percent);
	const reward = goal.rewardItem?.name ?? goal.reward;
	// Two short lines beside the faces, so "ends in" is never cut off next to
	// Open goal in a narrow window or the narrow third column (#944).
	const players = countLabel(goal.participants, "player");
	const ends = endsLine(goal.expiresAt, now);
	return (
		<article aria-label={`Community goal: ${goal.name}`} className={SHELL}>
			<p>
				<span className={cn(CHIP, "bg-foreground/[0.08] text-foreground")}>
					Community goal
				</span>
			</p>
			<h2 className={cn(TITLE, "mt-2")}>{goal.name}</h2>
			<div
				aria-label={`${goal.name}: community progress`}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={shown}
				aria-valuetext={`${shown}% done`}
				className="mt-3"
				role="progressbar"
			>
				<Stepper
					lead={shown / 100}
					segments={[{ done: shown >= 100, id: "goal", share: null }]}
				/>
			</div>
			<p className="mt-1 flex justify-between gap-2 text-muted-foreground text-xs tabular-nums">
				<span className="truncate">
					{fullNumber(goal.progress)} of {fullNumber(goal.goal)}
				</span>
				<b className="text-foreground">{shown}%</b>
			</p>
			{goal.overtime ? <LiveOvertime overtime={goal.overtime} /> : null}
			{reward ? (
				<LiveReward
					className="mt-3"
					item={goal.rewardItem}
					name={reward}
					points={goal.yourPoints}
				/>
			) : null}
			{goal.rewardTop ? (
				<p className="mt-2 text-muted-foreground text-xs">
					<CurrencyText>{goal.rewardTop}</CurrencyText>
				</p>
			) : null}
			<div className="mt-auto flex items-center gap-3 pt-3">
				<div className="flex min-w-0 flex-1 items-center gap-2">
					{goal.avatars.length > 0 ? (
						<span aria-hidden="true" className="flex shrink-0">
							{goal.avatars.map((avatar) => (
								<Picture
									alt=""
									className="-ml-1.5 size-5 rounded-full bg-foreground/10 ring-2 ring-card first:ml-0"
									key={avatar}
									referrerPolicy="no-referrer"
									size={[20, 20]}
									src={avatar}
								/>
							))}
						</span>
					) : null}
					<span className="flex min-w-0 flex-col text-muted-foreground text-xs tabular-nums leading-tight">
						<span className="truncate">{players}</span>
						{ends ? (
							<span
								className="whitespace-nowrap"
								title={atTitle("Ends", goal.expiresAt, zone, now)}
							>
								{ends}
							</span>
						) : null}
					</span>
				</div>
				<button
					className={SECONDARY}
					onClick={() => openSitePage(LIVE_PATHS.goal)}
					type="button"
				>
					Open goal
				</button>
			</div>
		</article>
	);
}
