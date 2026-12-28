// One shape for every step list on the site: the steps of a challenge pack,
// the tasks of a job, side, class or quest contract, and the challenges of a
// set on the challenges page. Each page turns its own data into these views;
// the timeline, the markers and the preview only read them.
import type { TfClassName } from "@hype/contracts/contracts-hub";
import type { ReactNode } from "react";

/**
 * - done: finished (a big check).
 * - current: counting now (a ring that fills with its progress).
 * - next: open, nothing counted yet, or after the current step in a sequence
 *   (a hollow circle).
 * - locked: not open yet, by date or behind another pack (a lock).
 */
export type StepState = "done" | "current" | "next" | "locked";

export interface StepView {
	/** The classes the step has to be played as, for the class marks. */
	classes: TfClassName[];
	/** Staff text: the map or mission. Empty when there is none. */
	detail: string;
	/** What counts, 0 when the step has no count (hidden or unknown). */
	goal: number;
	id: string;
	/** Limits the title does not carry: maps, modes, streaks. */
	notes: string[];
	progress: number;
	/** What the step pays on its own, as chips. Null: nothing of its own. */
	reward: ReactNode;
	/** The same reward, larger, for the preview. */
	rewardLarge: ReactNode;
	/** What the step is about ("Complete Wave 2"). */
	sentence: string;
	state: StepState;
	title: string;
	/** When a locked step opens; null when it opens with something else. */
	unlockAt: string | null;
	/** Its state in words, when `STATE_WORDS` doesn't fit. */
	words?: string;
}

export const isFinished = (progress: number, goal: number) =>
	goal > 0 && progress >= goal;

/**
 * The state of each step. In a sequence the first unfinished open step is
 * "current" even at 0; after it, and in a set, an open step is "current"
 * once it has some progress (the game counts every open step at once).
 */
export function stepStates(
	steps: readonly {
		goal: number;
		open: boolean;
		progress: number;
	}[],
	ordered: boolean
): StepState[] {
	let current = false;
	return steps.map((s) => {
		if (isFinished(s.progress, s.goal)) {
			return "done";
		}
		if (!s.open) {
			return "locked";
		}
		if (ordered && !current) {
			current = true;
			return "current";
		}
		// Every open step counts at once: one with progress shows it.
		return s.progress > 0 ? "current" : "next";
	});
}

/** Steps shown before "Show all": most packs fit, long tours fold. */
export const FOLDED = 6;

/** Which steps to show folded: from just before the first one left to do. */
export function foldWindow(states: readonly StepState[]): [number, number] {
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

export const STATE_WORDS: Record<StepState, string> = {
	current: "in progress",
	done: "done",
	locked: "locked",
	next: "not started",
};

/** "3 steps to go", "1 step to go", or null once the bonus is earned. */
export function stepsLeft(done: number, target: number): string | null {
	const left = Math.max(0, target - done);
	if (left === 0) {
		return null;
	}
	return left === 1 ? "1 step to go" : `${left} steps to go`;
}
