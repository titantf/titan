// What the tournament form holds while staff type (#108), and how it becomes
// the body the API takes.
import {
	defaultRounds,
	nextMonday,
	rewardPlacesProblem,
	scheduleProblem,
	TOURNAMENT_LIMITS,
} from "@hype/contracts/tournaments";
import type {
	StaffTournament,
	TournamentInput,
	TournamentRewardTier,
} from "@hype/contracts/tournaments-schemas";

import type { PickedReward } from "@/components/challenges/factory/reward-items";
import {
	goalProblem,
	newTask,
	type TaskDraft,
	taskDraft,
	taskInput,
	wholeNumber,
} from "@/components/player-contracts/designer/draft";
import { toViewerInput } from "@/lib/utc";
import { viewerZone } from "@/lib/zone";
import { shiftInput, typedInstant } from "@/lib/zoned-input";

export interface RoundDraft {
	/** `datetime-local` value, in the zone of the form. */
	endsAt: string;
	/** As typed; 0: everyone who finishes. The final has none. */
	keep: string;
	key: string;
	name: string;
	/** It opened, so it stays as its players got it. */
	opened: boolean;
	/** `datetime-local` value, in the zone of the form. */
	startsAt: string;
	/** The saved dates: one that was not touched is sent back as it was. */
	stored?: { endsAt: string; startsAt: string };
	/** null: the objective of a saved task is gone. */
	task: TaskDraft | null;
}

export interface TierDraft {
	from: string;
	items: PickedReward[];
	key: string;
	to: string;
}

export interface TournamentDraft {
	description: string;
	name: string;
	rewards: TierDraft[];
	rounds: RoundDraft[];
	/** The zone the dates are typed in, fixed while the form is open. */
	zone: string;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;

let made = 0;
const newKey = (): string => {
	made += 1;
	return `new-${made}`;
};

/** A blank tournament: the six rounds of two weeks from next Monday (UTC). */
export function newTournamentDraft(
	zone: string = viewerZone(),
	now: Date = new Date()
): TournamentDraft {
	return {
		description: "",
		name: "Battle of Titan.TF",
		rewards: [],
		rounds: defaultRounds(nextMonday(now)).map(
			({ endsAt, keep, name, startsAt }) => ({
				endsAt: toViewerInput(endsAt.toISOString(), zone),
				keep: String(keep),
				key: newKey(),
				name,
				opened: false,
				startsAt: toViewerInput(startsAt.toISOString(), zone),
				task: newTask(),
			})
		),
		zone,
	};
}

const tierDraft = ({
	fromPlace,
	items,
	toPlace,
}: TournamentRewardTier): TierDraft => ({
	from: String(fromPlace),
	items: items.map((r) => ({
		item: {
			id: r.itemId,
			image: r.image,
			legacyItemId: r.legacyItemId,
			name: r.name,
			quality: r.quality,
			type: r.type,
		},
		quantity: r.quantity,
	})),
	key: newKey(),
	to: String(toPlace),
});

/** A saved tournament as the form edits it. */
export const savedTournamentDraft = (
	saved: StaffTournament,
	zone: string = viewerZone()
): TournamentDraft => ({
	description: saved.description,
	name: saved.name,
	rewards: saved.rewards.map(tierDraft),
	rounds: saved.rounds.map(
		({ endsAt, input, keep, name, startsAt, state }) => ({
			endsAt: toViewerInput(endsAt, zone),
			keep: String(keep),
			key: newKey(),
			name,
			opened: state !== "upcoming",
			startsAt: toViewerInput(startsAt, zone),
			stored: { endsAt, startsAt },
			task: taskDraft(input),
		})
	),
	zone,
});

/**
 * The same tournament again: moved by whole weeks, so it keeps its days, to
 * the first time that is still ahead and after the one it was copied from.
 */
export function repeatedTournamentDraft(
	saved: StaffTournament,
	zone: string = viewerZone(),
	now: Date = new Date()
): TournamentDraft {
	const start = Date.parse(saved.rounds[0]?.startsAt ?? now.toISOString());
	const end = Date.parse(saved.rounds.at(-1)?.endsAt ?? now.toISOString());
	const by =
		Math.ceil((Math.max(now.getTime(), end) + HOUR_MS - start) / WEEK_MS) *
		WEEK_MS;
	const later = (iso: string) => new Date(Date.parse(iso) + by).toISOString();
	return savedTournamentDraft(
		{
			...saved,
			rounds: saved.rounds.map((round) => ({
				...round,
				endsAt: later(round.endsAt),
				startsAt: later(round.startsAt),
				state: "upcoming",
			})),
		},
		zone
	);
}

/**
 * A draft from the storage of the tab, with new keys: those it was stored with
 * may be taken since the page loaded again.
 */
export const keptTournamentDraft = (
	kept: TournamentDraft
): TournamentDraft => ({
	...kept,
	rewards: kept.rewards.map((tier) => ({ ...tier, key: newKey() })),
	rounds: kept.rounds.map((round) => ({ ...round, key: newKey() })),
});

/** The two moments of a round, or null while one is missing. */
function timesOf(
	{ endsAt, startsAt, stored }: RoundDraft,
	zone: string
): { endsAt: Date; startsAt: Date } | null {
	const from = typedInstant(startsAt, zone, stored?.startsAt);
	const to = typedInstant(endsAt, zone, stored?.endsAt);
	return from && to ? { endsAt: new Date(to), startsAt: new Date(from) } : null;
}

/** How long a round lasts, which limits the goal of its task. */
export function roundHours(round: RoundDraft, zone: string): number {
	const times = timesOf(round, zone);
	return times
		? Math.max(0, times.endsAt.getTime() - times.startsAt.getTime()) / HOUR_MS
		: 0;
}

/** What is wrong with round `i`, in one sentence, or null. */
export function roundProblem(
	{ rounds, zone }: TournamentDraft,
	i: number
): string | null {
	const round = rounds[i];
	if (!round || round.opened) {
		return null;
	}
	if (!round.name.trim()) {
		return "Give the round a name.";
	}
	const times = timesOf(round, zone);
	if (!times) {
		return "Set when the round starts and ends.";
	}
	const own = scheduleProblem([times]);
	if (own) {
		return `${own.replace("Round 1", "The round")}.`;
	}
	const last = rounds[i - 1];
	const before = last ? timesOf(last, zone) : null;
	if (before && times.startsAt < before.endsAt) {
		return "The round must start after the one before it ends.";
	}
	if (!round.task) {
		return "The task of this round is gone. Pick a new one.";
	}
	const goal = goalProblem(round.task, roundHours(round, zone));
	if (goal) {
		return `Task: ${goal.toLowerCase()}.`;
	}
	const keep = wholeNumber(round.keep);
	return i < rounds.length - 1 &&
		(keep === null || keep > TOURNAMENT_LIMITS.keepMax)
		? "Say how many players can go on, or 0 for everyone who finishes."
		: null;
}

const placesOf = ({ from, to }: TierDraft) => ({
	fromPlace: wholeNumber(from) ?? 0,
	toPlace: wholeNumber(to) ?? 0,
});

/** What is wrong with the rewards, or null. */
export function rewardsProblem({ rewards }: TournamentDraft): string | null {
	const places = rewards.map(placesOf);
	if (
		places.some(
			({ fromPlace, toPlace }) =>
				fromPlace < 1 || toPlace > TOURNAMENT_LIMITS.placeMax
		)
	) {
		return `Places go from 1 to ${TOURNAMENT_LIMITS.placeMax}.`;
	}
	const order = rewardPlacesProblem(places);
	if (order) {
		return `${order}.`;
	}
	if (rewards.some(({ items }) => items.length === 0)) {
		return "Add an item to every reward, or remove the empty one.";
	}
	return rewards.some(
		({ items }) => items.length > TOURNAMENT_LIMITS.rewardItemsMax
	)
		? `A reward can have at most ${TOURNAMENT_LIMITS.rewardItemsMax} items.`
		: null;
}

/** The body to send; null while something is missing. */
export function tournamentInputOf(
	draft: TournamentDraft
): TournamentInput | null {
	const last = draft.rounds.length - 1;
	const rounds = draft.rounds.flatMap((round, i) => {
		const times = timesOf(round, draft.zone);
		// The server keeps an opened round as it is, also when its task is gone.
		const task = round.task ?? (round.opened ? newTask() : null);
		return times && task
			? [
					{
						endsAt: times.endsAt.toISOString(),
						keep: i === last ? 1 : (wholeNumber(round.keep) ?? 0),
						name: round.name.trim(),
						startsAt: times.startsAt.toISOString(),
						task: { ...taskInput(task), servers: undefined },
					},
				]
			: [];
	});
	if (rounds.length < draft.rounds.length) {
		return null;
	}
	return {
		description: draft.description.trim(),
		name: draft.name.trim(),
		rewards: draft.rewards.map((tier) => ({
			...placesOf(tier),
			items: tier.items.map(({ item, quantity }) => ({
				itemId: item.id,
				quantity,
			})),
		})),
		rounds,
	};
}

/** One more round after the last: two days long, and the new final. */
export function withRound(rounds: readonly RoundDraft[]): RoundDraft[] {
	const last = rounds.at(-1);
	const startsAt = last?.endsAt ?? "";
	return [
		// The old final let one player through; now everyone who finishes goes on.
		...rounds.map((round) =>
			round === last && !round.opened ? { ...round, keep: "0" } : round
		),
		{
			endsAt: shiftInput(startsAt, 2 * DAY_MS),
			keep: "1",
			key: newKey(),
			name: "",
			opened: false,
			startsAt,
			task: newTask(),
		},
	];
}

/** Every round moved by `weeks`, at the same time of day. */
export const movedRounds = (
	rounds: readonly RoundDraft[],
	weeks: number
): RoundDraft[] =>
	rounds.map((round) => ({
		...round,
		endsAt: shiftInput(round.endsAt, weeks * WEEK_MS),
		startsAt: shiftInput(round.startsAt, weeks * WEEK_MS),
	}));

/** One more reward, for the place after the last one that has one. */
export function withTier(tiers: readonly TierDraft[]): TierDraft[] {
	const place = String((wholeNumber(tiers.at(-1)?.to ?? "0") ?? 0) + 1);
	return [...tiers, { from: place, items: [], key: newKey(), to: place }];
}
