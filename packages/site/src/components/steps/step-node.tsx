import type { StepState } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, LockIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import "./timeline.css";

export interface NodeLook {
	/** The mark is the reward or badge of the stage, not its number. */
	art?: boolean;
	/** A milestone, or the last stage: larger. */
	big?: boolean;
	/** In the circle until it is done: its number. */
	mark?: ReactNode;
	/** The current stage is reached: filled, with its ring. */
	reached?: boolean;
	/** How far the current stage is, 0 to 1. */
	share?: number | null;
	/** `sm` in a card and `xs` in a row have no room for a mark. */
	size?: "md" | "sm" | "xs";
	state: StepState;
}

/**
 * One stage on a timeline (#7003): a filled circle with a tick once done, a
 * larger one with a ring for the current one, an empty circle with its number
 * ahead, a lock when it is not open yet. Decorative: words say the same. The
 * tick is always there, so that it can come in when the state changes.
 */
export function StepNode({
	art = false,
	big = false,
	mark,
	reached = false,
	share = 0,
	size = "md",
	state,
}: NodeLook) {
	const locked = state === "locked";
	const face: ReactNode = locked && !art ? <LockIcon /> : mark;
	// Where no number fits, the lock takes the place of the tick.
	const Chip = locked && (art || size !== "md") ? LockIcon : CheckIcon;
	return (
		<span
			aria-hidden="true"
			className="tl-node"
			data-art={art ? "" : undefined}
			data-big={big ? "" : undefined}
			data-reached={reached ? "" : undefined}
			data-size={size}
			data-state={state}
			style={{ "--tl-p": reached ? 1 : (share ?? 0) } as CSSProperties}
		>
			{size === "md" ? <span className="tl-mark">{face}</span> : null}
			<Chip className="tl-tick" strokeWidth={size === "md" ? 3 : 4.5} />
		</span>
	);
}

/**
 * The line from one stage to the next, `fill` (0 to 1) of it filled. Null
 * keeps its room and draws nothing.
 */
export function StepLine({
	done = false,
	down,
	fill,
	gap = false,
	half,
}: {
	/** It leads out of a finished stage. */
	done?: boolean;
	/** Runs down the screen: always, or on a phone only. */
	down?: "always" | "phone";
	fill: number | null;
	/** Stages are left out here. */
	gap?: boolean;
	/** One half of the line between two rows or columns. */
	half?: "in" | "out";
}) {
	return (
		<span
			aria-hidden="true"
			className="tl-line"
			data-done={done ? "" : undefined}
			data-down={down}
			data-gap={gap ? "" : undefined}
			data-half={half}
			data-none={fill === null ? "" : undefined}
			style={{ "--tl-f": fill ?? 0 } as CSSProperties}
		/>
	);
}

/**
 * A node with the line on both sides, for a track whose stages are columns or
 * rows of their own. `before` is how full the line from the last stage is, and
 * `after` the one to the next; null at the ends.
 */
export function StepRail({
	after,
	before,
	className,
	down,
	...node
}: NodeLook & {
	after: number | null;
	before: number | null;
	className?: string;
	down?: "phone";
}) {
	const { state } = node;
	return (
		<span
			aria-hidden="true"
			className={cn("tl-rail", className)}
			data-down={down}
		>
			<StepLine
				done={state === "done" || state === "current"}
				down={down}
				fill={before === null ? null : Math.max(0, before * 2 - 1)}
				half="in"
			/>
			<StepNode {...node} />
			<StepLine
				done={state === "done"}
				down={down}
				fill={after === null ? null : Math.min(1, after * 2)}
				half="out"
			/>
		</span>
	);
}
