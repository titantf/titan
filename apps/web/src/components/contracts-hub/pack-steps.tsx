"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { ClassIcon } from "@/components/core/class-icon";

import { LocalTime } from "./hub-clock";
import { describeRule } from "./law-words";
import { Count, FillBar, Target } from "./task-bar";
import type { HubContract, HubPack, HubPackStep, HubTask } from "./types";

const LEADING_ON = /^on\s+/i;

/** Steps shown before "Show all": most packs fit, long tours fold. */
const FOLDED = 6;

type StepState = "done" | "current" | "locked";

const isDone = (task: HubTask) => task.goal > 0 && task.progress >= task.goal;

function stateOf(task: HubTask | undefined, packLocked: boolean): StepState {
	if (!task) {
		return "locked";
	}
	if (isDone(task)) {
		return "done";
	}
	return packLocked ? "locked" : "current";
}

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

function StepMark({ state, n }: { state: StepState; n: number }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-full font-semibold text-[11px] tabular-nums",
				state === "done" && "bg-success text-background",
				state === "current" &&
					"border-(--kind-text) border-2 text-(--kind-text)",
				state === "locked" && "bg-tint-strong text-muted-foreground"
			)}
		>
			{state === "done" ? <CheckIcon className="size-3" /> : null}
			{state === "locked" ? <LockIcon className="size-3" /> : null}
			{state === "current" ? n : null}
		</span>
	);
}

const STATE_WORDS: Record<StepState, string> = {
	current: "counting",
	done: "done",
	locked: "locked",
};

function Step({
	step,
	n,
	task,
	packLocked,
	nowMs,
}: {
	step: HubPackStep;
	n: number;
	task: HubTask | undefined;
	packLocked: boolean;
	nowMs: number;
}) {
	const state = stateOf(task, packLocked);
	const words = task ? describeRule(task.rule, task.goal) : null;
	const name = step.name ?? "Locked step";
	const detail = words ? detailOf(step, words.sentence, words.notes) : "";
	return (
		<li className="flex gap-2.5">
			<StepMark n={n} state={state} />
			<div className="min-w-0 flex-1 space-y-1">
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
					<FillBar label={name} max={task.goal} value={task.progress} />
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

/** Which steps to show folded: from just before the first one left to do. */
function foldWindow(states: StepState[]): [number, number] {
	if (states.length <= FOLDED) {
		return [0, states.length];
	}
	const next = states.findIndex((s) => s !== "done");
	const from = Math.max(
		0,
		Math.min((next < 0 ? states.length : next) - 1, states.length - FOLDED)
	);
	return [from, from + FOLDED];
}

/**
 * The steps of a campaign in order, each with its own progress: done,
 * counting now, or locked (and what opens it). The pack rules sit above them.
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
	const states = pack.steps.map((s) =>
		stateOf(s.taskId ? tasks.get(s.taskId) : undefined, packLocked)
	);
	const done = states.filter((s) => s === "done").length;
	const count =
		pack.steps.length === 1 ? "1 step" : `${pack.steps.length} steps`;
	const caption = packLocked && done === 0 ? count : `${count}, ${done} done`;
	const [from, to] = all ? [0, pack.steps.length] : foldWindow(states);
	const hidden = pack.steps.length - (to - from);
	return (
		<div className="space-y-3">
			<PackRules locked={packLocked} pack={pack} total={pack.steps.length} />
			<p className="font-medium text-muted-foreground text-xs">{caption}</p>
			<ol className="space-y-3">
				{pack.steps.slice(from, to).map((step, i) => (
					<Step
						key={step.taskId ?? `${step.unlockAt}-${from + i}`}
						n={from + i + 1}
						nowMs={nowMs}
						packLocked={packLocked}
						step={step}
						task={step.taskId ? tasks.get(step.taskId) : undefined}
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
