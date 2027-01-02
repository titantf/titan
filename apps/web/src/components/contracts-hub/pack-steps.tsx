"use client";

import { STATE_WORDS, type StepState, shareOf } from "@hype/contracts/steps";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";
import {
	StepLink,
	StepMarker,
	TotalMark,
} from "@/components/steps/step-marker";
import { foldWindow, stepStates } from "@/components/steps/step-model";
import { CountStepper, DoneStepper } from "@/components/steps/stepper";

import { LocalTime } from "./hub-clock";
import { describeRule } from "./law-words";
import { Count, Target } from "./task-bar";
import type { HubContract, HubPack, HubPackStep, HubTask } from "./types";

const LEADING_ON = /^on\s+/i;

/** The rings of the steps have the colour of the contract. */
const RING = { "--step": "var(--kind)" } as CSSProperties;

/** The pack art: the banner of its group across the top of the card. */
export function PackArt({ pack }: { pack: Pick<HubPack, "image"> }) {
	const [broken, setBroken] = useState(false);
	if (!pack.image || broken) {
		return null;
	}
	return (
		// biome-ignore lint/performance/noImgElement: legacy banners live on many hosts
		// biome-ignore lint/correctness/useImageSize: sized by the card
		// biome-ignore lint/a11y/noNoninteractiveElementInteractions: onError is a load event (hides broken art), not a user interaction
		<img
			alt=""
			className="aspect-[3/1] w-full rounded-lg bg-tint-strong object-cover"
			decoding="async"
			loading="lazy"
			onError={() => setBroken(true)}
			src={pack.image}
		/>
	);
}

function Chip({ children }: { children: ReactNode }) {
	return (
		<li className="inline-flex items-center gap-1 rounded-md bg-tint-strong px-1.5 py-0.5 text-xs">
			{children}
		</li>
	);
}

/**
 * The rules of the pack itself: what opens it and when the bonus pays. While
 * it is locked its lock panel says what opens it.
 */
function PackRules({
	locked,
	pack,
	total,
}: {
	locked: boolean;
	pack: HubPack;
	total: number;
}) {
	const { bonus } = pack;
	const after = locked ? [] : pack.after;
	if (after.length === 0 && !bonus && !pack.event) {
		return null;
	}
	return (
		<ul aria-label="Campaign rules" className="flex flex-wrap gap-1.5">
			{pack.event ? <Chip>Event campaign</Chip> : null}
			{after.map((p) => (
				<Chip key={p.name}>
					{p.done ? (
						<CheckIcon aria-hidden="true" className="size-3 text-success" />
					) : (
						<LockIcon aria-hidden="true" className="size-3" />
					)}
					After {p.name}
					<span className="sr-only">{p.done ? " (finished)" : ""}</span>
				</Chip>
			))}
			{bonus ? (
				<Chip>
					{bonus.target >= total
						? `Campaign bonus when all ${total} are done`
						: `Campaign bonus at any ${bonus.target} of ${total}`}
				</Chip>
			) : null}
		</ul>
	);
}

/** "on mvm_x" under a step says the map again: leave it out then. */
function detailOf(
	step: HubPackStep,
	sentence: string,
	notes: string[]
): string {
	const text = step.detail.trim();
	if (text === "") {
		return step.name === sentence ? "" : sentence;
	}
	const bare = text.replace(LEADING_ON, "").toLowerCase();
	return notes.some((n) => n.toLowerCase().includes(bare)) ? "" : text;
}

function Step({
	link,
	n,
	nowMs,
	ordered,
	state,
	step,
	task,
}: {
	/** Draw the line down to the next step. */
	link: boolean;
	n: number;
	nowMs: number;
	/** The steps have to be done in this order: they get their numbers. */
	ordered: boolean;
	state: StepState;
	step: HubPackStep;
	task: HubTask | undefined;
}) {
	const words = task ? describeRule(task.rule, task.goal) : null;
	const name = step.name ?? "Locked step";
	const detail = words ? detailOf(step, words.sentence, words.notes) : "";
	return (
		<li className="flex gap-2.5">
			<div className="flex w-7 shrink-0 flex-col items-center">
				<StepMarker
					goal={task?.goal ?? 0}
					n={ordered ? n : null}
					progress={task?.progress ?? 0}
					state={state}
				/>
				{link ? (
					<StepLink
						goal={task?.goal ?? 0}
						progress={task?.progress ?? 0}
						state={state}
					/>
				) : null}
			</div>
			<div className="min-w-0 flex-1 space-y-1 pt-1 pb-3">
				<div className="flex items-start justify-between gap-3">
					<p className="flex min-w-0 items-start gap-1.5 text-sm leading-5">
						<span className="sr-only">
							Step {n}, {STATE_WORDS[state]}:{" "}
						</span>
						{words?.classes.map((c) => (
							<ClassIcon key={c} named={name !== words.sentence} tfClass={c} />
						))}
						<span
							className={cn(
								"min-w-0 font-medium",
								state !== "current" && "text-muted-foreground"
							)}
						>
							{name}
						</span>
					</p>
					{task && task.goal > 0 && state === "locked" ? (
						<Target max={task.goal} />
					) : null}
					{task && task.goal > 0 && state !== "locked" ? (
						<Count max={task.goal} value={task.progress} />
					) : null}
				</div>
				{detail ? (
					<p className="line-clamp-3 whitespace-pre-line text-muted-foreground text-xs">
						{detail}
					</p>
				) : null}
				{state === "current" && task && task.goal > 1 ? (
					<CountStepper
						label={name}
						max={task.goal}
						thin
						value={task.progress}
					/>
				) : null}
				{words && words.notes.length > 0 ? (
					<p className="text-muted-foreground text-xs">
						{words.notes.join(" · ")}
					</p>
				) : null}
				{step.unlockAt ? (
					<p className="text-muted-foreground text-xs">
						Unlocks <LocalTime date={step.unlockAt} nowMs={nowMs} />
					</p>
				) : null}
			</div>
		</li>
	);
}

const keyOf = (step: HubPackStep, i: number) =>
	step.taskId ?? `${step.unlockAt}-${i}`;

/**
 * The steps of a campaign, each with its own progress: done, counting now, or
 * locked (and what opens it). The pack rules and the bar sit above them.
 */
export function PackSteps({
	contract,
	pack,
	nowMs,
}: {
	contract: HubContract;
	pack: HubPack;
	nowMs: number;
}) {
	const [all, setAll] = useState(false);
	const tasks = new Map(contract.tasks.map((t) => [t.id, t]));
	const packLocked = contract.status === "locked";
	const steps = pack.steps.map((step) => {
		const task = step.taskId ? tasks.get(step.taskId) : undefined;
		return {
			goal: task?.goal ?? 0,
			open: Boolean(task) && !packLocked,
			progress: task?.progress ?? 0,
			step,
			task,
		};
	});
	const states = stepStates(steps, pack.ordered);
	const done = states.filter((s) => s === "done").length;
	const [from, to] = all ? [0, pack.steps.length] : foldWindow(states);
	const hidden = pack.steps.length - (to - from);
	return (
		<div className="space-y-3">
			<PackRules locked={packLocked} pack={pack} total={pack.steps.length} />
			{packLocked && done === 0 ? (
				<p className="font-medium text-muted-foreground text-xs">
					{steps.length === 1 ? "1 step" : `${steps.length} steps`}
				</p>
			) : (
				// The columns of the steps, so its bar is as wide as theirs (#5267).
				<div className="flex items-center gap-2.5">
					<TotalMark done={done === steps.length} />
					<DoneStepper
						className="flex-1"
						segments={steps.map(({ goal, progress, step }, i) => ({
							done: states[i] === "done",
							id: keyOf(step, i),
							locked: states[i] === "locked",
							share: states[i] === "current" ? shareOf(progress, goal) : null,
						}))}
					/>
				</div>
			)}
			<ol style={RING}>
				{steps.slice(from, to).map(({ step, task }, i) => (
					<Step
						key={keyOf(step, from + i)}
						link={pack.ordered && from + i < to - 1}
						n={from + i + 1}
						nowMs={nowMs}
						ordered={pack.ordered}
						state={states[from + i] ?? "locked"}
						step={step}
						task={task}
					/>
				))}
			</ol>
			{hidden > 0 || all ? (
				<Button
					aria-expanded={all}
					className="text-muted-foreground"
					onClick={() => setAll((v) => !v)}
					size="sm"
					variant="ghost"
				>
					{all ? "Show fewer steps" : `Show all ${pack.steps.length} steps`}
				</Button>
			) : null}
		</div>
	);
}
