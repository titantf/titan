import type { StepState } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";

import { StepLine, StepNode } from "@/components/steps/step-node";

/** The mark of one step in a list that runs down the page. */
export function StepMarker({
	state,
	n,
	progress,
	goal,
}: {
	state: StepState;
	/** Null for steps in any order. */
	n: number | null;
	progress: number;
	goal: number;
}) {
	return (
		<StepNode
			mark={n}
			share={goal > 0 ? Math.min(1, Math.max(0, progress / goal)) : 0}
			state={state}
		/>
	);
}

/**
 * Stands over the marks of the steps, beside the bar for all of them. It is no
 * ring, so it does not look like one more step. Decorative. Drawn here, not
 * from an icon file: that file pulled a whole chunk into the campaign page.
 */
export function TotalMark({ done }: { done: boolean }) {
	return (
		<span
			aria-hidden="true"
			className={cn(
				"inline-flex size-7 shrink-0 items-center justify-center rounded-full",
				done
					? "bg-success text-background"
					: "bg-tint-strong text-muted-foreground"
			)}
		>
			<svg
				aria-hidden="true"
				className="size-4"
				fill="none"
				focusable="false"
				stroke="currentColor"
				strokeLinecap="round"
				strokeWidth="2"
				viewBox="0 0 16 16"
			>
				<path d="M2.5 4h.01M6 4h7.5M2.5 8h.01M6 8h7.5M2.5 12h.01M6 12h7.5" />
			</svg>
		</span>
	);
}

/** The line from one step down to the next, filled as far as this one is. */
export function StepLink({
	goal,
	progress,
	state,
}: {
	goal: number;
	progress: number;
	state: StepState;
}) {
	const done = state === "done";
	const share = goal > 0 ? Math.min(1, Math.max(0, progress / goal)) : 0;
	const now = state === "current" ? share : 0;
	return <StepLine done={done} down="always" fill={done ? 1 : now} />;
}
