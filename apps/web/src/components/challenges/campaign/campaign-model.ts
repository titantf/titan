// The campaign view's data (titan#1329): which campaigns a switch shows, the
// one that is open, its steps in order with their states, the bonus and the
// segments of its bar. Pure, so the list, the header and the steps agree.
import { plainText } from "@hype/contracts/colour-codes";
import { compareStepNames, readsInOrder } from "@hype/contracts/step-order";

import { type StepState, stepStates } from "@/components/steps/step-model";

import { setsIn, waitsForEvent } from "../hub-search";
import type {
	Hub,
	HubCategory,
	HubChallenge,
	HubSet,
	RewardView,
} from "../types";

/** The switch above the campaign list (`?show=`). */
export const SHOWS = ["live", "completed", "expired"] as const;
export type Show = (typeof SHOWS)[number];

export const SHOW_LABELS: Record<Show, string> = {
	completed: "Completed",
	expired: "Expired",
	live: "Live",
};

export const showOf = (value: string | null): Show =>
	SHOWS.find((s) => s === value) ?? "live";

/**
 * Steps in the server's order (hub-challenges.ts): open steps by name in
 * reading order ("Act V" before "Act IX"), then locked steps by the date they
 * open, then locked steps with no date.
 */
export function stepOrder(steps: readonly HubChallenge[]): HubChallenge[] {
	const rank = (c: HubChallenge) => {
		if (!c.locked) {
			return 0;
		}
		return c.unlockAt ? 1 : 2;
	};
	const date = (c: HubChallenge) => {
		if (!c.locked) {
			return "";
		}
		return c.unlockAt ?? "";
	};
	return [...steps].sort(
		(a, b) =>
			rank(a) - rank(b) ||
			date(a).localeCompare(date(b)) ||
			compareStepNames(a.name ?? "", b.name ?? "")
	);
}

/** A sequence, as the server reads it: numbered names or dated steps. */
export const inOrder = (challenges: readonly HubChallenge[]): boolean =>
	challenges.some((c) => c.locked) ||
	readsInOrder(challenges.map((c) => c.name ?? ""));

export const isStepDone = (c: HubChallenge): boolean => {
	const points = c.points ?? 0;
	return c.status === "completed" || (points > 0 && c.progress >= points);
};

export interface CampaignStep {
	challenge: HubChallenge;
	goal: number;
	progress: number;
	state: StepState;
}

export interface Campaign {
	/** Steps the bonus needs (all of them unless staff set fewer). */
	bonusTarget: number;
	category: HubCategory;
	done: number;
	/** The campaign waits for another one, or for the event's server. */
	locked: boolean;
	ordered: boolean;
	set: HubSet;
	steps: CampaignStep[];
}

/** Not open to the player yet: `lockedBy` first, or the event's server. */
export const isWaiting = (set: HubSet): boolean =>
	set.lockedBy.length > 0 || waitsForEvent(set);

/** What a waiting campaign opens with; "" when it is open. */
export function waitWords(set: HubSet): string {
	if (waitsForEvent(set)) {
		return "Join the event server to unlock";
	}
	return set.lockedBy.length > 0
		? `Opens when you finish ${set.lockedBy.join(" and ")}`
		: "";
}

export function campaignOf(
	category: HubCategory,
	set: HubSet,
	show: Show
): Campaign {
	const locked = show === "live" && isWaiting(set);
	// The host of an event put its contracts in order, and all of them count
	// from the start.
	const ordered = !set.event && inOrder(set.challenges);
	const inPlace = set.event ? set.challenges : stepOrder(set.challenges);
	const raw = inPlace.map((challenge) => {
		const finished = isStepDone(challenge);
		const points = Math.max(0, Math.floor(challenge.points ?? 0));
		const goal = finished ? Math.max(points, 1) : points;
		const progress = finished
			? goal
			: Math.min(goal, Math.max(0, Math.floor(challenge.progress)));
		return { challenge, goal, open: !(challenge.locked || locked), progress };
	});
	const states = stepStates(raw, ordered);
	const steps = raw.map((s, i) => ({
		challenge: s.challenge,
		goal: s.goal,
		progress: s.progress,
		state: states[i] ?? "next",
	}));
	const done = steps.filter((s) => s.state === "done").length;
	const bonus = set.bonusAvailable ?? set.bonusMine;
	return {
		bonusTarget: Math.min(bonus?.target ?? steps.length, steps.length),
		category,
		done,
		locked,
		ordered,
		set,
		steps,
	};
}

/** The campaign has a bonus row: set rewards or Titan Plus months. */
export const hasBonus = (c: Campaign): boolean =>
	c.steps.length > 0 && (c.set.rewards.length > 0 || c.set.plusMonths > 0);

export const bonusEarned = (c: Campaign): boolean =>
	c.steps.length > 0 && c.done >= c.bonusTarget;

/** "Finish all 8 steps", "Finish 5 of 8 steps". */
export function bonusGoal(c: Campaign): string {
	const total = c.steps.length;
	if (c.bonusTarget >= total) {
		return total === 1 ? "Finish the step" : `Finish all ${total} steps`;
	}
	return `Finish ${c.bonusTarget} of ${total} steps`;
}

export interface Segment {
	done: boolean;
	id: string;
	/** The step counting now in a sequence: how far it is, 0 to 1. */
	share: number | null;
}

/**
 * One segment per step. A sequence marks the step counting now (filled
 * partway); a campaign in any order fills its done steps from the left.
 */
export function segmentsOf(c: Campaign): Segment[] {
	if (!c.ordered) {
		return c.steps.map((s, i) => ({
			done: i < c.done,
			id: s.challenge.id,
			share: null,
		}));
	}
	let marked = false;
	return c.steps.map((s) => {
		const current = !marked && s.state === "current";
		marked ||= current;
		const share = s.goal > 0 ? s.progress / s.goal : 0;
		return {
			done: s.state === "done",
			id: s.challenge.id,
			share: current ? share : null,
		};
	});
}

export interface CampaignGroup {
	category: HubCategory;
	sets: HubSet[];
}

/** The groups the switch shows, each with its campaigns. */
export const groupsOf = (hub: Hub, show: Show): CampaignGroup[] =>
	hub.categories
		.map((category) => ({ category, sets: setsIn(category, show) }))
		.filter((g) => g.sets.length > 0);

/**
 * The open campaign: `?set=` when the switch shows it, else the first live
 * campaign that still has steps left and is not waiting, else the first.
 */
export function pickCampaign(
	groups: readonly CampaignGroup[],
	id: string | null,
	show: Show
): Campaign | null {
	const all = groups.flatMap((g) =>
		g.sets.map((set) => ({ category: g.category, set }))
	);
	const chosen = id ? all.find((e) => e.set.id === id) : undefined;
	const open = chosen ?? all.find((e) => ready(e.set)) ?? all[0];
	return open ? campaignOf(open.category, open.set, show) : null;
}

/** Open to play and still has steps to do. */
function ready(set: HubSet): boolean {
	if (isWaiting(set)) {
		return false;
	}
	return set.challenges.some((c) => !(c.locked || isStepDone(c)));
}

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** "9 d", "5 h", "12 min": how long until `iso`, or null once past. */
export function timeLeft(iso: string, nowMs: number): string | null {
	const ms = new Date(iso).getTime() - nowMs;
	if (!(ms > 0)) {
		return null;
	}
	if (ms >= DAY) {
		return `${Math.floor(ms / DAY)} d`;
	}
	if (ms >= HOUR) {
		return `${Math.floor(ms / HOUR)} h`;
	}
	return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

/** Ends within 3 days: the list shows the time left in red. */
export const endsSoon = (iso: string | null, nowMs: number): boolean => {
	if (!iso) {
		return false;
	}
	const ms = new Date(iso).getTime() - nowMs;
	return ms > 0 && ms < 3 * DAY;
};

const UNIQUE = /^(\d[\d,]*\s+)?Unique\s+/;

/**
 * A reward's words: "250 Credits", "Key", "Strange Rocket Launcher". The
 * server's label without the Unique quality every plain item carries.
 */
export const rewardWords = (r: RewardView): string =>
	plainText(r.label || r.name).replace(UNIQUE, "$1");

/** "1 month of Titan Plus", "2 years of Titan Plus". */
export function plusWords(months: number): string {
	if (months % 12 === 0) {
		const years = months / 12;
		return `${years === 1 ? "1 year" : `${years} years`} of Titan Plus`;
	}
	return `${months === 1 ? "1 month" : `${months} months`} of Titan Plus`;
}
