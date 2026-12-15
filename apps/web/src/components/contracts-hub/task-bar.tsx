import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { Num } from "@/components/core/num";

import { describeRule } from "./law-words";
import type { HubTask, TfClassName } from "./types";

/** The class a task has to be played as: its TF2 silhouette. */
export function ClassMark({ tfClass }: { tfClass: TfClassName }) {
	return (
		<span
			aria-hidden="true"
			className="inline-block size-5 shrink-0 overflow-hidden rounded-full bg-tint-strong text-foreground/80"
		>
			<svg aria-hidden="true" className="block size-full" focusable="false">
				<use href={`/avatars/class/${tfClass}.svg#s`} />
			</svg>
		</span>
	);
}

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

/**
 * One task: its sentence (written from the rule unless staff named it), the
 * count, the bar, and the limits of the rule in one muted line. `bare` hides
 * the sentence where the card's title already is that sentence (quests);
 * `plain` lists the goal without a bar (offers, locked contracts).
 */
export function TaskBar({
	task,
	bare = false,
	plain = false,
}: {
	task: HubTask;
	bare?: boolean;
	plain?: boolean;
}) {
	const words = describeRule(task.rule, task.goal);
	const sentence = task.label ?? words.sentence;
	return (
		<li className="space-y-1.5">
			{bare ? (
				<div className="flex items-center gap-3">
					<FillBar
						className="flex-1"
						label={sentence}
						max={task.goal}
						value={task.progress}
					/>
					<Count max={task.goal} value={task.progress} />
				</div>
			) : (
				<>
					<div className="flex items-start justify-between gap-3">
						<p className="flex min-w-0 items-start gap-1.5 text-sm leading-5">
							{words.classes.map((c) => (
								<ClassMark key={c} tfClass={c} />
							))}
							<span className="min-w-0">{sentence}</span>
						</p>
						{plain && task.goal <= 0 ? null : (
							<Count max={task.goal} value={task.progress} />
						)}
					</div>
					{plain ? null : (
						<FillBar label={sentence} max={task.goal} value={task.progress} />
					)}
				</>
			)}
			{words.notes.length > 0 ? (
				<p className="text-muted-foreground text-xs">
					{words.notes.join(" · ")}
				</p>
			) : null}
		</li>
	);
}
