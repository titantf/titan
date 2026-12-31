import { CheckIcon } from "lucide-react";

import { ClassIcon } from "@/components/core/class-icon";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { CountStepper } from "@/components/steps/stepper";

import { describeRule } from "./law-words";
import type { HubTask } from "./types";

/** "18 / 25", with a tick when the goal is met. Never more than the goal. */
export function Count({
	value,
	max,
	unit,
}: {
	value: number;
	max: number;
	unit?: string;
}) {
	const done = max > 0 && value >= max;
	return (
		<span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold text-xs tabular-nums">
			{done ? (
				<>
					<CheckIcon aria-hidden="true" className="size-3.5 text-success" />
					<span className="sr-only">Done: </span>
				</>
			) : null}
			<Num value={Math.min(value, max)} />
			<span className="font-normal text-muted-foreground">
				/ <Num value={max} />
				{unit ? ` ${unit}` : ""}
			</span>
		</span>
	);
}

/** The goal alone, for a contract that cannot count anything yet. */
export function Target({ max, unit }: { max: number; unit?: string }) {
	return (
		<span className="shrink-0 font-semibold text-xs tabular-nums">
			<span className="sr-only">Goal: </span>
			<Num value={max} />
			{unit ? ` ${unit}` : ""}
		</span>
	);
}

/** What stands at the end of a task's line. */
function TaskCount({ locked, task }: { locked: boolean; task: HubTask }) {
	return locked ? (
		<Target max={task.goal} />
	) : (
		<Count max={task.goal} value={task.progress} />
	);
}

/**
 * How far a task is: a bar, with the count at its end when no line above says
 * it. One of `several` has a thin one, and none once it is done: the bar over
 * the tasks has a segment for each (#5177).
 */
function TaskProgress({
	counted,
	sentence,
	several,
	task,
}: {
	counted: boolean;
	sentence: string;
	several: boolean;
	task: HubTask;
}) {
	if (several && task.progress >= task.goal) {
		return null;
	}
	return (
		<div className="flex items-center gap-3">
			<CountStepper
				className="flex-1"
				label={sentence}
				max={task.goal}
				thin={several}
				value={task.progress}
			/>
			{counted ? <Count max={task.goal} value={task.progress} /> : null}
		</div>
	);
}

/**
 * One task: its sentence (written from the rule unless staff named it), the
 * count, the bar, and the limits of the rule in one muted line. `bare` hides
 * the sentence where the card's title already is that sentence (quests);
 * `plain` lists the goal without a bar (offers); `locked` says only the goal;
 * `several` is one task of a list.
 */
export function TaskBar({
	task,
	bare = false,
	locked = false,
	plain = false,
	several = false,
}: {
	task: HubTask;
	bare?: boolean;
	locked?: boolean;
	plain?: boolean;
	several?: boolean;
}) {
	const words = describeRule(task.rule, task.goal);
	const sentence = task.label ?? words.sentence;
	if (bare && locked && words.notes.length === 0) {
		return null;
	}
	return (
		<li className="space-y-1.5">
			{bare ? null : (
				<div className="flex items-start justify-between gap-3">
					<p className="flex min-w-0 items-start gap-1.5 text-sm leading-5">
						{words.classes.map((c) => (
							// The rule's own sentence says the class; a staff label may not.
							<ClassIcon key={c} named={Boolean(task.label)} tfClass={c} />
						))}
						<span className="min-w-0">
							{sentence}
							{task.bonusCents ? (
								<>
									{" "}
									<CurrencyAmount
										amount={task.bonusCents}
										className="font-semibold"
										currency="credits"
										sign="+"
									/>
								</>
							) : null}
						</span>
					</p>
					{(plain || locked) && task.goal <= 0 ? null : (
						<TaskCount locked={locked} task={task} />
					)}
				</div>
			)}
			{locked || (plain && !bare) ? null : (
				<TaskProgress
					counted={bare}
					sentence={sentence}
					several={several}
					task={task}
				/>
			)}
			{words.notes.length > 0 ? (
				<p className="text-muted-foreground text-xs">
					{words.notes.join(" · ")}
				</p>
			) : null}
		</li>
	);
}
