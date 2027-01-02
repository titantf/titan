"use client";

import { STATE_WORDS } from "@hype/contracts/steps";
import { Button } from "@hype/ui/components/button";
import {
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@hype/ui/components/sheet";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { LocalTime } from "@/components/contracts-hub/hub-clock";
import { ClassIcon } from "@/components/core/class-icon";
import { CountStepper } from "@/components/steps/stepper";
import { formatNumberFull } from "@/lib/format";

import { StepMarker } from "./step-marker";
import type { StepView } from "./step-model";
import { StepSheet } from "./step-sheet";

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section className="space-y-1.5">
			<h3 className="font-medium text-muted-foreground text-xs">{title}</h3>
			{children}
		</section>
	);
}

/** The sheet's heading: where the step sits, its marker, title and state. */
function StepHead({
	step,
	n,
	heading,
	place,
}: {
	step: StepView;
	/** Null for steps in any order. */
	n: number | null;
	heading: string;
	place: string;
}) {
	const words = step.words ?? STATE_WORDS[step.state];
	return (
		<SheetHeader className="pr-12">
			<p className="text-muted-foreground text-xs">
				{heading} · {place}
			</p>
			<div className="flex items-start gap-3 pt-1">
				<StepMarker
					goal={step.goal}
					n={n}
					progress={step.progress}
					state={step.state}
				/>
				<div className="min-w-0 flex-1 space-y-0.5">
					<SheetTitle className="flex items-start gap-1.5">
						{step.classes.map((c) => (
							<ClassIcon
								key={c}
								named={step.title !== step.sentence}
								tfClass={c}
							/>
						))}
						<span className="min-w-0">{step.title}</span>
					</SheetTitle>
					<SheetDescription>
						{words[0]?.toUpperCase()}
						{words.slice(1)}
						{step.goal > 0 && step.state !== "locked"
							? ` · ${formatNumberFull(Math.min(step.progress, step.goal))} of ${formatNumberFull(step.goal)}`
							: ""}
					</SheetDescription>
				</div>
			</div>
		</SheetHeader>
	);
}

/** What to do, the rules, the time rule and the reward of one step. */
function StepBody({
	step,
	limit,
	nowMs,
	children,
}: {
	step: StepView;
	limit?: ReactNode;
	nowMs: number;
	children?: ReactNode;
}) {
	const detail = step.detail.trim();
	return (
		<div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-2">
			{step.state === "current" && step.goal > 1 ? (
				<CountStepper
					label={step.title}
					max={step.goal}
					value={step.progress}
				/>
			) : null}
			<Section title="What to do">
				<p className="whitespace-pre-line">{step.sentence}</p>
				{detail && detail !== step.sentence ? (
					<p className="whitespace-pre-line text-muted-foreground">{detail}</p>
				) : null}
			</Section>
			{step.notes.length > 0 ? (
				<Section title="Rules">
					<ul className="list-disc space-y-0.5 pl-4">
						{step.notes.map((note) => (
							<li key={note}>{note}</li>
						))}
					</ul>
				</Section>
			) : null}
			{step.unlockAt || limit ? (
				<Section title="Time">
					{step.unlockAt ? (
						<p>
							Opens <LocalTime date={step.unlockAt} nowMs={nowMs} />
						</p>
					) : null}
					{limit ? <div>{limit}</div> : null}
				</Section>
			) : null}
			<Section title="Reward for this step">
				{step.rewardLarge ?? (
					<p className="text-muted-foreground">
						No reward of its own; it counts toward the bonus.
					</p>
				)}
			</Section>
			{children}
		</div>
	);
}

/**
 * One step up close: what to do, its map, class and mode rules, the time
 * rule and what it pays. Previous and next walk the other steps, locked ones
 * too, so a player can read ahead. The step's leaderboard is under its
 * reward (#1955).
 */
export function StepPreview({
	action,
	steps,
	index,
	onIndex,
	ordered,
	heading,
	limit,
	accent,
	nowMs,
	leaderboard,
}: {
	/** A button for the open step, above Previous and Next. */
	action?: (index: number) => ReactNode;
	steps: StepView[];
	/** The step open now; null: closed. */
	index: number | null;
	onIndex: (index: number | null) => void;
	ordered: boolean;
	heading: string;
	limit?: ReactNode;
	accent: string;
	nowMs: number;
	/** The leaderboard of a step; null when it has none. */
	leaderboard?: (index: number) => ReactNode;
}) {
	const step = index === null ? null : (steps[index] ?? null);
	const n = (index ?? 0) + 1;
	const total = steps.length;
	const board = index === null ? null : leaderboard?.(index);
	const place = ordered ? `Step ${n} of ${total}` : `${n} of ${total}`;
	return (
		<StepSheet
			accent={accent}
			onClose={() => onIndex(null)}
			open={step !== null}
		>
			{step ? (
				<StepHead
					heading={heading}
					n={ordered ? n : null}
					place={place}
					step={step}
				/>
			) : null}
			{step ? (
				<>
					{/* A step of its own: it starts at the top, with its own board. */}
					<StepBody key={step.id} limit={limit} nowMs={nowMs} step={step}>
						{board ? <Section title="Leaderboard">{board}</Section> : null}
					</StepBody>
					<SheetFooter className="mt-0">
						{index === null ? null : action?.(index)}
						<div className="flex justify-between gap-2">
							<Button
								data-swipe="previous"
								disabled={n <= 1}
								onClick={() => onIndex(n - 2)}
								variant="outline"
							>
								<ChevronLeftIcon aria-hidden="true" />
								Previous
								<span className="sr-only"> step</span>
							</Button>
							<Button
								data-swipe="next"
								disabled={n >= total}
								onClick={() => onIndex(n)}
								variant="outline"
							>
								Next
								<span className="sr-only"> step</span>
								<ChevronRightIcon aria-hidden="true" />
							</Button>
						</div>
					</SheetFooter>
				</>
			) : null}
		</StepSheet>
	);
}
