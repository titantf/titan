// The parts of a contracts list (#990), the same in every view: what the
// player works on now, what they can take, what is done, what ended without
// pay, what is still locked. Inside a part the cards keep the order of the picked sort. Also the
// short words a card or row says about its part: the next reward and the clock.
import type { DisplayState } from "@hype/contracts/contracts-hub-state";

import { displayState, endsAtMs } from "./hub-model";
import { spanText } from "./hub-words";
import type { HubContract, HubPack, HubReward, HubTask } from "./types";

export const HUB_SECTIONS = [
	"active",
	"available",
	"completed",
	"ended",
	"locked",
] as const;
export type HubSection = (typeof HUB_SECTIONS)[number];

export const SECTION_TITLE: Record<HubSection, string> = {
	active: "Active",
	available: "Available",
	completed: "Completed",
	ended: "Ended",
	locked: "Locked",
};

const SECTION_OF: Record<DisplayState, HubSection> = {
	active: "active",
	claimed: "completed",
	ended: "ended",
	late: "active",
	locked: "locked",
	offered: "available",
	ready: "completed",
};

export const sectionOf = (c: HubContract, nowMs: number): HubSection =>
	SECTION_OF[displayState(c, nowMs)];

export interface SectionList {
	id: HubSection;
	list: HubContract[];
	/** How many of them wait to be claimed. */
	ready: number;
}

/** The list cut into its parts, in order; a part with nothing is left out. */
export function sectionsOf(
	list: readonly HubContract[],
	nowMs: number
): SectionList[] {
	return HUB_SECTIONS.flatMap((id) => {
		const own = list.filter((c) => sectionOf(c, nowMs) === id);
		const ready = own.filter((c) => displayState(c, nowMs) === "ready").length;
		return own.length > 0 ? [{ id, list: own, ready }] : [];
	});
}

const share = (task: HubTask): number =>
	task.goal > 0 ? task.progress / task.goal : 1;

/** The rewards of the campaign step that pays next. */
function nextStepRewards(
	pack: HubPack,
	tasks: readonly HubTask[]
): HubReward[] {
	const byId = new Map(tasks.map((t) => [t.id, t]));
	const left = pack.steps.flatMap((step) => {
		const task = step.taskId ? byId.get(step.taskId) : undefined;
		return task && share(task) < 1 && step.rewards.length > 0
			? [{ done: share(task), rewards: step.rewards }]
			: [];
	});
	// Steps in any order: the one closest to done pays first.
	if (!pack.ordered) {
		left.sort((a, b) => b.done - a.done);
	}
	return left[0]?.rewards ?? [];
}

/** What the player gets next: a campaign's next step, else the contract's pay. */
export function nextReward(c: HubContract): HubReward[] {
	const step = c.pack ? nextStepRewards(c.pack, c.tasks) : [];
	return step.length > 0 ? step : c.rewards;
}

/** The clock of a contract in a few words, for a row of the list. */
export function clockLine(c: HubContract, nowMs: number): string {
	const state = displayState(c, nowMs);
	const end = endsAtMs(c, state);
	switch (state) {
		case "active":
			return end === null ? "No time limit" : `${spanText(end - nowMs)} left`;
		case "late":
			return `Late, fee in ${spanText((end ?? nowMs) - nowMs)}`;
		case "ready":
			return "Ready to claim";
		case "claimed":
			return "Claimed";
		case "ended":
			return "Ended";
		case "locked":
			return c.lockedReason ?? "Locked";
		default:
			return c.timeLimitSeconds === null
				? "No time limit"
				: `${spanText(c.timeLimitSeconds * 1000)} to finish`;
	}
}
