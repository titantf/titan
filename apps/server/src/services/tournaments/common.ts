// Shared parts of the tournaments (#108): the stored rows as they are read,
// the errors, and the links.

import { createHash } from "node:crypto";
import { DomainError } from "@hype/contracts/errors";
import type { PlayerContractTaskInput } from "@hype/contracts/player-contracts";
import {
	TOURNAMENT_ERROR_CODES as CODES,
	TOURNAMENT_PAGE,
	type TournamentPlayerStatus,
	type TournamentStatus,
} from "@hype/contracts/tournaments";
import { type mongoose, TournamentModel } from "@hype/db";

import type { BuiltTask } from "../player-contracts/law";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

export interface RoundDoc {
	advanced: number | null;
	built: BuiltTask;
	challengeId: ObjectId | null;
	challengeSetId: ObjectId | null;
	checkedAt: Date | null;
	cutAt: Date | null;
	endsAt: Date;
	entered: number | null;
	keep: number;
	name: string;
	openedAt: Date | null;
	startsAt: Date;
	task: PlayerContractTaskInput;
}

export interface RewardTierDoc {
	fromPlace: number;
	items: { itemId: ObjectId; quantity: number }[];
	toPlace: number;
}

export interface TournamentDoc {
	_id: ObjectId;
	cancelledAt: Date | null;
	createdById: ObjectId;
	description: string;
	endedAt: Date | null;
	name: string;
	rewards: RewardTierDoc[];
	rewardsPaidAt: Date | null;
	rounds: RoundDoc[];
	status: TournamentStatus;
	winnerId: ObjectId | null;
}

export interface PlayerDoc {
	_id: ObjectId;
	enteredAt: Date;
	paidAt: Date | null;
	place: number | null;
	results: {
		completedAt: Date | null;
		progress: number;
		rank: number;
		round: number;
	}[];
	round: number;
	skip: "banned" | "deleted" | "excluded" | null;
	status: TournamentPlayerStatus;
	steamId: string;
	tournamentId: ObjectId;
	userId: ObjectId;
}

export const notFound = () =>
	new DomainError(404, CODES.notFound, "That tournament was not found.");

/** The tournament, or 404. */
export async function tournamentOf(
	id: ObjectId | string,
	session?: Session
): Promise<TournamentDoc> {
	const doc = await TournamentModel.findById(id)
		.session(session ?? null)
		.lean<TournamentDoc>();
	if (!doc) {
		throw notFound();
	}
	return doc;
}

/**
 * The version of what staff can change, to tell an old form. Not the time of
 * the last write: rounds that open and a check against another tournament
 * write to the row too, and must not refuse anyone's edit.
 */
export function contentVersion({
	description,
	name,
	rewards,
	rounds,
}: Pick<TournamentDoc, "description" | "name" | "rewards" | "rounds">): string {
	const content = [
		name,
		description,
		rewards.map(({ fromPlace, items, toPlace }) => [
			fromPlace,
			toPlace,
			items.map(({ itemId, quantity }) => [String(itemId), quantity]),
		]),
		rounds.map((round) => [
			round.name,
			round.startsAt,
			round.endsAt,
			round.keep,
			round.task,
		]),
	];
	return createHash("sha256").update(JSON.stringify(content)).digest("hex");
}

export const tournamentHref = (id: ObjectId | string): string =>
	`${TOURNAMENT_PAGE}?id=${String(id)}`;

/** The rounds of the tournament as one window. */
export function windowOf(rounds: readonly { endsAt: Date; startsAt: Date }[]): {
	endsAt: Date;
	startsAt: Date;
} {
	const [first] = rounds;
	const last = rounds.at(-1);
	if (!(first && last)) {
		throw new Error("a tournament has no rounds");
	}
	return { endsAt: last.endsAt, startsAt: first.startsAt };
}

/**
 * The round in play: the first one that is not counted. Null when all are
 * counted, or the tournament is not on.
 */
export function currentRoundOf({
	rounds,
	status,
}: Pick<TournamentDoc, "rounds" | "status">): number | null {
	if (status !== "running") {
		return null;
	}
	const i = rounds.findIndex((round) => !round.cutAt);
	return i === -1 ? null : i;
}
