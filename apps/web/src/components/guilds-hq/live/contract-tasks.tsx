"use client";

import type { HubTask } from "@hype/contracts/contracts-hub";
import type {
	GuildContractRun,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import {
	GUILD_CONTRACT_TAKES_MAX,
	GUILD_RUN_POINTS,
	taskPoints,
} from "@hype/contracts/guild-picks-rules";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ListChecksIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { taskSegments } from "@/components/contracts-hub/contract-stepper";
import { describeRule } from "@/components/contracts-hub/law-words";
import { Count } from "@/components/contracts-hub/task-bar";
import { ClassIcon } from "@/components/core/class-icon";
import { Num } from "@/components/core/num";
import { CountStepper, DoneStepper } from "@/components/steps/stepper";

import { amount } from "../words";

/** Tasks on the card itself; the rest are one press away. */
const SHOWN = 3;

/** The task bars take `--kind`: here the brand colour. */
const BAR_COLOUR = { "--kind": "var(--brand)" } as CSSProperties;

/** Where the viewer stands on this contract, over the tasks. */
const RUN_WORDS: Record<NonNullable<GuildContractRun["status"]>, string> = {
	active: "Your progress",
	complete: "You finished this run",
	rewarded: "You finished this run",
};

const caption = (run: GuildContractRun): string =>
	run.status ? RUN_WORDS[run.status] : "Not started yet";

/**
 * One task: what to do, how far the viewer is, and the points it gives. One of
 * `several` has a thin bar, and none once it is done.
 */
function TaskLine({
	points,
	several,
	task,
}: {
	points: number;
	several: boolean;
	task: HubTask;
}) {
	const words = describeRule(task.rule, task.goal);
	const sentence = task.label ?? words.sentence;
	const bar = task.goal > 0 && !(several && task.progress >= task.goal);
	return (
		<li className="space-y-1.5">
			<div className="flex items-start justify-between gap-3">
				<p className="flex min-w-0 items-start gap-1.5 text-sm leading-5">
					{words.classes.map((c) => (
						<ClassIcon key={c} named={Boolean(task.label)} tfClass={c} />
					))}
					<span className="min-w-0 break-words">{sentence}</span>
				</p>
				{task.goal > 0 ? <Count max={task.goal} value={task.progress} /> : null}
			</div>
			{bar ? (
				<CountStepper
					label={sentence}
					max={task.goal}
					thin={several}
					value={task.progress}
				/>
			) : null}
			<div className="flex justify-between gap-3 text-muted-foreground text-xs">
				<span className="min-w-0">{words.notes.join(" · ")}</span>
				<span className="shrink-0 font-medium tabular-nums">
					+{points} points
				</span>
			</div>
		</li>
	);
}

/** Score contracts: one bar for the whole score, then what adds to it. */
function ScoreTasks({
	run,
	tasks,
}: {
	run: GuildContractRun;
	tasks: readonly HubTask[];
}) {
	return (
		<div className="space-y-2">
			<div className="flex items-center gap-3">
				<CountStepper
					className="flex-1"
					label="Contract score"
					max={run.scoreGoal}
					value={run.score}
				/>
				<Count max={run.scoreGoal} unit="CP" value={run.score} />
			</div>
			<ul className="space-y-1 text-sm">
				{tasks.map((task) => (
					<li className="flex items-baseline gap-2" key={task.id}>
						<span className="w-16 shrink-0 font-semibold text-xs tabular-nums">
							+<Num value={task.goal} /> CP
						</span>
						<span className="min-w-0 break-words">
							{task.label ?? describeRule(task.rule, 1).sentence}
						</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/**
 * What one run of a guild contract asks: each task with the viewer's own
 * progress and the points it gives. `limit` shows only the first few.
 */
export function ContractTaskList({
	contract,
	limit = Number.POSITIVE_INFINITY,
}: {
	contract: GuildPickedContract;
	limit?: number;
}) {
	const { run } = contract;
	// An API from before the progress was sent: the task texts alone.
	if (!run) {
		return contract.tasks.length > 0 ? (
			<ul className="list-disc space-y-1 pl-4 text-sm">
				{contract.tasks.slice(0, limit).map((text) => (
					<li key={text}>{text}</li>
				))}
			</ul>
		) : null;
	}
	const shown = run.tasks.slice(0, limit);
	const points = taskPoints(run.tasks.length);
	const several = run.tasks.length > 1;
	return (
		<div className="space-y-2.5" style={BAR_COLOUR}>
			<div className="flex items-baseline justify-between gap-3 text-xs">
				<p className="font-semibold">{caption(run)}</p>
				<p className="shrink-0 text-muted-foreground tabular-nums">
					{GUILD_RUN_POINTS} points in all
				</p>
			</div>
			{run.scoreGoal > 0 ? (
				<ScoreTasks run={run} tasks={shown} />
			) : (
				<>
					{several && run.status ? (
						<DoneStepper segments={taskSegments(run.tasks)} />
					) : null}
					<ul className="space-y-3">
						{shown.map((task) => (
							<TaskLine
								key={task.id}
								points={points}
								several={several}
								task={task}
							/>
						))}
					</ul>
				</>
			)}
		</div>
	);
}

/** The tasks on the card: the first few, and the button to all of them. */
export function CardTasks({
	contract,
	onOpen,
}: {
	contract: GuildPickedContract;
	onOpen: () => void;
}) {
	const total = contract.run?.tasks.length ?? contract.tasks.length;
	return (
		<div className="min-w-0 space-y-2">
			<ContractTaskList contract={contract} limit={SHOWN} />
			<Button className="-ml-2" onClick={onOpen} size="sm" variant="ghost">
				<ListChecksIcon aria-hidden="true" />
				{total > SHOWN ? `Show all ${total} tasks` : "Show details"}
			</Button>
		</div>
	);
}

/** The opened card: the full text and every task (a drawer on phones). */
export function ContractDetails({
	contract,
	onOpenChange,
	open,
}: {
	contract: GuildPickedContract;
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="font-display font-extrabold text-2xl uppercase">
						{contract.name}
					</DialogTitle>
					<DialogDescription className="whitespace-pre-line">
						{contract.description ||
							`Finish the tasks to add points to ${contract.run ? "your" : "the"} guild's bar.`}
					</DialogDescription>
				</DialogHeader>
				<ContractTaskList contract={contract} />
				<p className="text-muted-foreground text-xs">
					A finished run adds {GUILD_RUN_POINTS} points to the guild's bar. Each
					member can take it {GUILD_CONTRACT_TAKES_MAX} times a week and add up
					to {amount(contract.cap)}.
				</p>
			</DialogContent>
		</Dialog>
	);
}
