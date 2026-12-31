"use client";

// The steps of a job that runs by itself (publishing a Workshop item, #1756),
// one under the other with a status icon each. The steps a player works
// through have their own timeline (step-marker.tsx).
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { SkipForwardIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { RelativeTime } from "@/components/site/relative-time";

import "./job-steps.css";

/**
 * - pending: its turn has not come yet.
 * - running: worked on now.
 * - waiting: something outside the job is missing (`detail` says what).
 * - failed: `detail` says why.
 * - skipped: this job does not need the step.
 */
export type JobStepState =
	"done" | "failed" | "pending" | "running" | "skipped" | "waiting";

export interface JobStepView {
	/** What the reader can do about it (Retry), next to the detail. */
	action?: ReactNode;
	/** When it was last worked on. */
	at?: string | null;
	detail?: ReactNode;
	id: string;
	label: string;
	state: JobStepState;
	/** The state in words, also for screen readers. */
	stateLabel: string;
}

const DISC = "flex size-5 items-center justify-center rounded-full";

function Mark({ className }: { className: string }) {
	return (
		<span className={cn(DISC, className)}>
			<svg
				aria-hidden="true"
				className="size-3"
				fill="none"
				focusable="false"
				stroke="currentColor"
				strokeLinecap="round"
				strokeWidth="2.5"
				viewBox="0 0 12 12"
			>
				<path d="M6 2v4.5M6 9.75v.01" />
			</svg>
		</span>
	);
}

/** Decorative: the row says the state in words. */
function StepIcon({
	finished,
	state,
}: {
	/** It got done while the page was open. */
	finished: boolean;
	state: JobStepState;
}) {
	switch (state) {
		case "done":
			return (
				<span
					className={cn(
						DISC,
						"bg-success text-background",
						finished && "job-step-finished"
					)}
				>
					<svg
						aria-hidden="true"
						className="size-3"
						fill="none"
						focusable="false"
						stroke="currentColor"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="2"
						viewBox="0 0 12 12"
					>
						<path d="M2.5 6.5 5 9l4.5-5.5" pathLength={1} strokeDasharray="1" />
					</svg>
				</span>
			);
		case "failed":
			return <Mark className="bg-destructive text-background" />;
		case "waiting":
			return <Mark className="bg-warning text-background" />;
		case "running":
			return <Spinner className="size-5" role="presentation" />;
		case "skipped":
			return (
				<span className={cn(DISC, "bg-tint-strong text-muted-foreground")}>
					<SkipForwardIcon className="size-3" />
				</span>
			);
		default:
			return (
				<span
					className={cn(DISC, "ring-2 ring-muted-foreground/40 ring-inset")}
				/>
			);
	}
}

type Seen = Pick<JobStepView, "id" | "state">;

/** The steps that got done while the page was open: only those are animated. */
export function finishedSince(
	before: readonly Seen[],
	now: readonly Seen[],
	finished: readonly string[]
): string[] {
	return now
		.filter(({ id, state }) => {
			const was = before.find((step) => step.id === id)?.state;
			return (
				state === "done" &&
				(finished.includes(id) || (was !== undefined && was !== "done"))
			);
		})
		.map(({ id }) => id);
}

const stateKey = (steps: readonly Seen[]) =>
	steps.map(({ id, state }) => `${id}:${state}`).join(" ");

function useFinished(steps: readonly JobStepView[]): string[] {
	const [seen, setSeen] = useState<{
		finished: string[];
		steps: readonly Seen[];
	}>({ finished: [], steps });
	if (stateKey(seen.steps) === stateKey(steps)) {
		return seen.finished;
	}
	const finished = finishedSince(seen.steps, steps, seen.finished);
	setSeen({ finished, steps });
	return finished;
}

/** What was done or went wrong, and what the reader can do about it. */
function StepNote({ action, detail, state }: JobStepView) {
	if (!(detail || action)) {
		return null;
	}
	return (
		<div className="flex items-start justify-between gap-3">
			<p
				className={cn(
					"wrap-anywhere min-w-0 text-xs",
					state === "failed" ? "text-destructive" : "text-muted-foreground"
				)}
			>
				{detail}
			</p>
			{action ? <div className="shrink-0">{action}</div> : null}
		</div>
	);
}

function StepRow({
	finished,
	last,
	step,
}: {
	finished: boolean;
	last: boolean;
	step: JobStepView;
}) {
	const { at, label, state, stateLabel } = step;
	return (
		<li
			aria-current={state === "running" ? "step" : undefined}
			className="flex gap-3"
			data-state={state}
		>
			<div aria-hidden="true" className="flex shrink-0 flex-col items-center">
				<StepIcon finished={finished} state={state} />
				{last ? null : (
					<span
						className={cn(
							"my-1 min-h-3 w-px flex-1",
							state === "done" ? "bg-success" : "bg-border"
						)}
						data-slot="job-step-line"
					/>
				)}
			</div>
			<div className={cn("min-w-0 flex-1 space-y-1", !last && "pb-4")}>
				<div className="flex flex-wrap items-baseline justify-between gap-x-3">
					<p
						className={cn(
							"font-medium text-sm",
							state === "skipped" && "text-muted-foreground",
							state === "running" &&
								"in-data-lite:shimmer-none in-data-quiet:shimmer-none motion-safe:shimmer"
						)}
					>
						<span className="sr-only">{stateLabel}: </span>
						{label}
					</p>
					<p className="text-muted-foreground text-xs">
						<span aria-hidden="true">
							{stateLabel}
							{at ? ", " : null}
						</span>
						{at ? <RelativeTime date={at} /> : null}
					</p>
				</div>
				<StepNote {...step} />
			</div>
		</li>
	);
}

export function JobSteps({ steps }: { steps: readonly JobStepView[] }) {
	const finished = useFinished(steps);
	return (
		<ol className="rounded-2xl bg-card p-4">
			{steps.map((step, index) => (
				<StepRow
					finished={finished.includes(step.id)}
					key={step.id}
					last={index === steps.length - 1}
					step={step}
				/>
			))}
		</ol>
	);
}
