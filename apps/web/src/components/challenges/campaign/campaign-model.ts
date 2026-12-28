// The campaign view's data (titan#1329): which campaigns a switch shows, the
// one that is open, its steps in order with their states, the bonus and the
// segments of its bar. Pure, so the list, the header and the steps agree.
import { plainText } from "@hype/contracts/colour-codes";
import { fullNumber } from "@hype/contracts/number-format";
import { compareStepNames, readsInOrder } from "@hype/contracts/step-order";

import {
	STATE_WORDS,
	type StepState,
	stepStates,
	stepsLeft,
} from "@/components/steps/step-model";

import { isIn, startsAt, waitsForEvent } from "../hub-search";
import type {
	Hub,
	HubCategory,
	HubChallenge,
	HubSet,
	RewardView,
} from "../types";

/** The three kinds of campaign a player sees. "live" has the unstarted too. */
export const SHOWS = ["live", "completed", "expired"] as const;
export type Show = (typeof SHOWS)[number];

/** The quick filters above the campaign list, in order (`?show=`, #1859). */
export const SHOW_CHOICES = ["all", ...SHOWS] as const;
export type ShowChoice = (typeof SHOW_CHOICES)[number];

export const SHOW_LABELS: Record<ShowChoice, string> = {
	all: "All",
	completed: "Completed",
	expired: "Expired",
	live: "In Progress",
};

export const showOf = (value: string | null): ShowChoice =>
	SHOW_CHOICES.find((choice) => choice === value) ?? "live";

/** Over, and the player never had it: it is in none of the three kinds. */
const isMissed = (set: HubSet): boolean =>
	set.expired && set.buckets.length === 0 && !set.event && !set.hasCode;

/**
 * Whether the choice lists the campaign. A search of All also finds one that
 * the player missed, so the link of a past event still opens its campaign.
 */
export const inShow = (
	set: HubSet,
	choice: ShowChoice,
	searched = false
): boolean =>
	choice === "all"
		? SHOWS.some((show) => isIn(set, show)) || (searched && isMissed(set))
		: isIn(set, choice);

/** The kind a listed campaign is drawn as. */
export const laneOf = (set: HubSet, choice: ShowChoice): Show => {
	if (choice !== "all") {
		return choice;
	}
	const kind = SHOWS.find((show) => isIn(set, show));
	return kind ?? (set.expired ? "expired" : "live");
};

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
	/** It waits for its start, for another one, or for the event's server. */
	locked: boolean;
	ordered: boolean;
	set: HubSet;
	steps: CampaignStep[];
}

/** Not open yet: its start, `lockedBy` first, the event's server, or its gems. */
export const isWaiting = (set: HubSet): boolean =>
	set.lockedBy.length > 0 ||
	waitsForEvent(set) ||
	startsAt(set) !== null ||
	unlockPrice(set) !== null;

/**
 * Gems that open it right now (#190), or null: it is free, the player has it,
 * or something else comes first.
 */
export const unlockPrice = (set: HubSet): number | null =>
	set.gemPrice &&
	set.lockedBy.length === 0 &&
	!waitsForEvent(set) &&
	startsAt(set) === null
		? set.gemPrice
		: null;

/** What the player has to do to open it; "" when it is open, or has a date or a price. */
export function waitWords(set: HubSet): string {
	if (waitsForEvent(set)) {
		return "Join the event server to unlock";
	}
	return set.lockedBy.length > 0
		? `Opens when you finish ${set.lockedBy.join(" and ")}`
		: "";
}

/** No step of an ended campaign is counting now, whatever its progress. */
const stateIn = (set: HubSet, state: StepState): StepState =>
	set.expired && state === "current" ? "next" : state;

export function campaignOf(
	category: HubCategory,
	set: HubSet,
	show: Show
): Campaign {
	const locked = show === "live" && isWaiting(set);
	// The host of an event put its contracts in order, and all of them count
	// from the start. So do those of a campaign that opens on one date.
	const ordered =
		!(set.event || startsAt(set)) &&
		(inOrder(set.challenges) || set.challenges.some((c) => c.opensAfterHours));
	const inPlace =
		set.event || set.ownOrder ? set.challenges : stepOrder(set.challenges);
	const raw = inPlace.map((challenge) => {
		const finished = isStepDone(challenge);
		const points = Math.max(0, Math.floor(challenge.points ?? 0));
		const goal = finished ? Math.max(points, 1) : points;
		const progress = finished
			? goal
			: Math.min(goal, Math.max(0, Math.floor(challenge.progress)));
		const open = !(challenge.locked || challenge.opensAt || locked);
		return { challenge, goal, open, progress };
	});
	const states = stepStates(raw, ordered);
	const steps = raw.map((s, i) => ({
		challenge: s.challenge,
		goal: s.goal,
		progress: s.progress,
		state: stateIn(set, states[i] ?? "next"),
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

/** What is left to do, in words. Nothing is once the campaign has ended. */
export function leftWords(c: Campaign): string {
	const bonus = hasBonus(c);
	const left = stepsLeft(c.done, bonus ? c.bonusTarget : c.steps.length);
	if (left) {
		return c.set.expired ? "Not finished" : left;
	}
	return bonus ? "Bonus earned" : "All steps done";
}

/** A step's state in words: "in progress", or "not finished" after the end. */
export const stateWords = (set: HubSet, state: StepState): string =>
	set.expired && state !== "done" ? "not finished" : STATE_WORDS[state];

/** "Finish all 8 steps", "Finish 5 of 8 steps". */
export function bonusGoal(c: Campaign): string {
	const total = c.steps.length;
	if (c.bonusTarget >= total) {
		return total === 1 ? "Finish the step" : `Finish all ${total} steps`;
	}
	return `Finish ${c.bonusTarget} of ${total} steps`;
}

/** Texts that only say which part it is: "Stage 9", "Wave 16 - 30", "6 Waves". */
const ONLY_A_PART = /^((stage|wave) \d+( - \d+)?|\d+ waves?)$/i;

/**
 * What to do in a step. Some staff texts name only a place or a part ("on
 * Christmas Wonderland", "Stage 9"): the step's name says what to do there.
 */
export function stepSentence(name: string, about: string): string {
	if (!(name && about)) {
		return about || name;
	}
	if (about.startsWith("on ")) {
		return `${name} ${about}`;
	}
	return ONLY_A_PART.test(about) ? `${name}, ${about.toLowerCase()}` : about;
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

/** The groups a quick filter shows, each with its campaigns. */
export const groupsOf = (
	hub: Hub,
	show: ShowChoice,
	searched = false
): CampaignGroup[] =>
	hub.categories
		.map((category) => ({
			category,
			sets: category.sets.filter((set) => inShow(set, show, searched)),
		}))
		.filter((g) => g.sets.length > 0);

/** Every listed campaign in one row, in the order they follow each other (#1860). */
export const campaignsOf = (
	groups: readonly CampaignGroup[],
	show: ShowChoice
): Campaign[] =>
	groups.flatMap(({ category, sets }) =>
		sets.map((set) => campaignOf(category, set, laneOf(set, show)))
	);

/** Open to play and still has steps to do. */
const isPlayable = (set: HubSet): boolean =>
	isIn(set, "live") &&
	!isWaiting(set) &&
	set.challenges.some((c) => !(c.locked || c.opensAt || isStepDone(c)));

/**
 * The page opens on its first campaign, so that is one the player can play:
 * the first group that has one leads, and in it they come first.
 */
export function playableFirst(
	groups: readonly CampaignGroup[]
): CampaignGroup[] {
	const first = groups.find((g) => g.sets.some(isPlayable));
	if (!first) {
		return [...groups];
	}
	const sets = [
		...first.sets.filter(isPlayable),
		...first.sets.filter((set) => !isPlayable(set)),
	];
	return [{ ...first, sets }, ...groups.filter((g) => g !== first)];
}

/** A link names a campaign the player has, but its quick filter hides it. */
export const hidesLinked = (hub: Hub, id: string, show: ShowChoice): boolean =>
	hub.categories.some(({ sets }) =>
		sets.some(
			(set) => set.id === id && inShow(set, "all") && !inShow(set, show)
		)
	);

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

/** "Ends in 9 d", or "Ended" once past. */
export function endWords(iso: string, nowMs: number): string {
	const left = timeLeft(iso, nowMs);
	return left ? `Ends in ${left}` : "Ended";
}

/** It is over with no end date in the past: its steps can't be played any more. */
export const endedEarly = (
	{ expired, expiresAt }: Pick<HubSet, "expired" | "expiresAt">,
	nowMs: number
): boolean =>
	expired && (expiresAt === null || timeLeft(expiresAt, nowMs) !== null);

/** "Starts in 6 d", for a campaign that is not open yet. */
export function startWords(iso: string, nowMs: number): string {
	const left = timeLeft(iso, nowMs);
	return left ? `Starts in ${left}` : "Starts now";
}

/** "Free in 6 d", for a pack with gems before its free day; "" for the others. */
export function freeWords(set: HubSet, nowMs: number): string {
	if (!set.freeAt) {
		return "";
	}
	const left = timeLeft(set.freeAt, nowMs);
	return left ? `Free in ${left}` : "Free now";
}

/** "500 gems, free in 6 d": what a campaign to unlock with gems asks. */
export function priceWords(set: HubSet, price: number, nowMs: number): string {
	const free = freeWords(set, nowMs);
	const gems = `${fullNumber(price)} gems`;
	return free ? `${gems}, ${free.toLowerCase()}` : gems;
}

/** Ends within 3 days: the list shows the time left in red. */
export const endsSoon = (iso: string | null, nowMs: number): boolean => {
	if (!iso) {
		return false;
	}
	const ms = new Date(iso).getTime() - nowMs;
	return ms > 0 && ms < 3 * DAY;
};

/**
 * A campaign that is about to end leads the page, the soonest first, with the
 * group it is in: a three day event would sit under a hundred campaigns that
 * never end. Only one the player can still play counts.
 */
export function endingFirst(
	groups: readonly CampaignGroup[],
	nowMs: number
): CampaignGroup[] {
	const endOf = (set: HubSet): number =>
		set.expiresAt && endsSoon(set.expiresAt, nowMs) && isPlayable(set)
			? new Date(set.expiresAt).getTime()
			: Number.MAX_SAFE_INTEGER;
	const firstEnd = (group: CampaignGroup) => Math.min(...group.sets.map(endOf));
	return groups
		.map((group) => ({
			...group,
			sets: group.sets.toSorted((a, b) => endOf(a) - endOf(b)),
		}))
		.sort((a, b) => firstEnd(a) - firstEnd(b));
}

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
