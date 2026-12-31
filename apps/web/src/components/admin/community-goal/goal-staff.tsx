"use client";

// The numbers behind the weekly community goal, for admins (#1284): this
// week's, and what every contract of the pool would get if a week began now.
import {
	communityBonusHours,
	communityBonusText,
} from "@hype/contracts/community-bonus";
import type {
	CommunityGoalAdmin,
	CommunityGoalNumbers,
	CommunityGoalPoolRow,
} from "@hype/contracts/community-goals";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { UsersIcon } from "lucide-react";
import { useState } from "react";

import { StatusPill } from "@/components/admin/kit/status-pill";
import {
	EmptyState,
	Panel,
	PanelTitle,
	StatTile,
} from "@/components/admin/kit/surface";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { formatViewerDateTime } from "@/lib/utc";

import { PoolBonusForm } from "./bonus-form";
import { GOAL_KEY, GOAL_PATH, PoolGoalForm, WeekGoalForm } from "./goal-forms";
import { limitText, numbersText, SHARE_TEXT, SOURCE_TEXT } from "./goal-model";
import { OvertimeStaff } from "./overtime-form";

type Week = NonNullable<CommunityGoalAdmin["current"]>;

function NumberTiles({
	isStart,
	numbers,
}: {
	isStart: boolean;
	numbers: CommunityGoalNumbers;
}) {
	const { weeks } = numbers;
	const past = `From past ${weeks.length === 1 ? "week" : "weeks"} ${weeks.join(", ")} of this contract.`;
	return (
		<div className="grid gap-3 sm:grid-cols-3">
			<StatTile
				hint={
					isStart
						? "Played in the first days of this week."
						: (limitText(numbers) ??
							`${formatNumberFull(numbers.playersSeen)} played in the 7 days before.`)
				}
				label="Players expected"
				value={formatNumberFull(numbers.players)}
			/>
			<StatTile
				hint={
					isStart
						? "Measured in the first days of this week."
						: SHARE_TEXT[numbers.shareSource]
				}
				label="Players who help"
				value={`${numbers.sharePercent}%`}
			/>
			<StatTile
				hint={
					isStart ? "In a full week, going on as the first days did." : past
				}
				label="Points of one helper"
				value={formatNumberFull(numbers.pointsPerHelper)}
			/>
		</div>
	);
}

function ThisWeek({ week }: { week: Week }) {
	const [isOpen, setOpen] = useState(false);
	return (
		<section className="grid gap-3">
			<Panel>
				<PanelTitle
					actions={
						week.completed || isOpen ? null : (
							<Button
								onClick={() => setOpen(true)}
								size="sm"
								variant="secondary"
							>
								Change goal
							</Button>
						)
					}
					hint={`Week ${week.week}, ends ${formatViewerDateTime(week.endsAt)}.${week.completed ? " The goal is met, so it stays as it is." : ""}`}
					title={week.name}
				/>
				<div className="mt-4 flex flex-wrap items-center gap-3">
					<p className="text-sm tabular-nums">
						{formatNumberFull(week.progress)} of {formatNumberFull(week.goal)}
					</p>
					<StatusPill tone={week.completed ? "good" : "neutral"}>
						{week.source ? SOURCE_TEXT[week.source] : "From before the formula"}
					</StatusPill>
					{week.bonus ? (
						<StatusPill>{`Bonus: ${bonusLine(week.bonus)}`}</StatusPill>
					) : null}
				</div>
				{isOpen ? (
					<WeekGoalForm onDone={() => setOpen(false)} week={week} />
				) : null}
			</Panel>
			{week.numbers ? (
				<NumberTiles isStart={week.source === "start"} numbers={week.numbers} />
			) : null}
		</section>
	);
}

const bonusLine = (bonus: NonNullable<CommunityGoalPoolRow["bonus"]>) =>
	`${communityBonusText(bonus)} for ${communityBonusHours(bonus)}`;

function PoolRow({ row }: { row: CommunityGoalPoolRow }) {
	const [open, setOpen] = useState<"bonus" | "goal" | null>(null);
	const close = () => setOpen(null);
	const { goal, numbers, source } = row.next;
	return (
		<li>
			<Panel>
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1">
						<h3 className="break-words font-semibold">{row.name}</h3>
						<p className="text-sm tabular-nums">
							Next goal: {formatNumberFull(goal)}
						</p>
						<p className="text-muted-foreground text-xs">
							{numbers
								? numbersText(numbers)
								: "No past week of this contract tells what a helper adds."}
						</p>
						<p className="text-muted-foreground text-xs">
							Bonus when the goal is met:{" "}
							{row.bonus ? bonusLine(row.bonus) : "none"}
						</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{row.enabled ? null : <StatusPill>Off</StatusPill>}
						<StatusPill tone={source === "formula" ? "good" : "wait"}>
							{SOURCE_TEXT[source]}
						</StatusPill>
						{open ? null : (
							<>
								<Button
									aria-label={`Change the bonus of ${row.name}`}
									onClick={() => setOpen("bonus")}
									size="sm"
									variant="secondary"
								>
									Bonus
								</Button>
								<Button
									aria-label={`Change the goal of ${row.name}`}
									onClick={() => setOpen("goal")}
									size="sm"
									variant="secondary"
								>
									Goal
								</Button>
							</>
						)}
					</div>
				</div>
				{open === "goal" ? <PoolGoalForm onDone={close} row={row} /> : null}
				{open === "bonus" ? <PoolBonusForm onDone={close} row={row} /> : null}
			</Panel>
		</li>
	);
}

export function CommunityGoalStaff() {
	const query = useQuery({
		queryFn: () => api.get<CommunityGoalAdmin>(GOAL_PATH),
		queryKey: GOAL_KEY,
	});
	return (
		<QueryState
			empty={
				<EmptyState icon={UsersIcon} title="No community contracts so far" />
			}
			error={firstLoadError(query)}
			isEmpty={query.data?.pool.length === 0}
			loading={query.isPending}
			onRetry={query.refetch}
			skeleton={<SkeletonList className="h-28" count={4} />}
		>
			{query.data ? (
				<div className="space-y-8">
					{query.data.current ? <ThisWeek week={query.data.current} /> : null}
					{query.data.overtime ? (
						<OvertimeStaff overtime={query.data.overtime} />
					) : null}
					<section className="space-y-3">
						<h2 className="font-semibold text-lg">
							Every contract, if its week began now
						</h2>
						<ul className="grid gap-3">
							{query.data.pool.map((row) => (
								<PoolRow key={row.id} row={row} />
							))}
						</ul>
					</section>
				</div>
			) : null}
		</QueryState>
	);
}
