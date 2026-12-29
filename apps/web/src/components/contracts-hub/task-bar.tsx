import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { ClassIcon } from "@/components/core/class-icon";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";

import { describeRule } from "./law-words";
import type { HubTask } from "./types";

/** A thick bar that fills in the card's kind colour, green once full. */
export function FillBar({
	value,
	max,
	label,
	className,
}: {
	value: number;
	max: number;
	label: string;
	className?: string;
}) {
	const done = max > 0 && value >= max;
	const percent = max > 0 ? Math.min(100, (value / max) * 100) : 0;
	return (
		<div
			aria-label={label}
			aria-valuemax={max}
			aria-valuemin={0}
			aria-valuenow={Math.min(value, max)}
			className={cn(
				"h-2.5 overflow-hidden rounded-[3px] bg-tint-strong",
				className
			)}
			role="progressbar"
		>
			<div
				className={cn(
					"h-full rounded-[3px] transition-[width] duration-500 ease-out motion-reduce:transition-none",
					done ? "bg-success" : "bg-(--kind)"
				)}
				style={{ width: `${percent}%` }}
			/>
		</div>
	);
}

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
		<span className="inline-flex shrink-0 items-center gap-1 font-semibold text-xs tabular-nums">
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
 * One task: its sentence (written from the rule unless staff named it), the
 * count, the bar, and the limits of the rule in one muted line. `bare` hides
 * the sentence where the card's title already is that sentence (quests);
 * `plain` lists the goal without a bar (offers); `locked` says only the goal.
 */
export function TaskBar({
	task,
	bare = false,
	locked = false,
	plain = false,
}: {
	task: HubTask;
	bare?: boolean;
	locked?: boolean;
	plain?: boolean;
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
			{bare && !locked ? (
				<div className="flex items-center gap-3">
					<FillBar
						className="flex-1"
						label={sentence}
						max={task.goal}
						value={task.progress}
					/>
					<Count max={task.goal} value={task.progress} />
				</div>
			) : null}
			{bare || plain || locked ? null : (
				<FillBar label={sentence} max={task.goal} value={task.progress} />
			)}
			{words.notes.length > 0 ? (
				<p className="text-muted-foreground text-xs">
					{words.notes.join(" · ")}
				</p>
			) : null}
		</li>
	);
}
