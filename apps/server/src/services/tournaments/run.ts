// The minute job of the tournaments (#108, jobs/tournaments.ts): opens a
// round when its time comes, enters players, counts the round after its end,
// pays the places and posts the result. All state is in the database and
// every step does only what is still open, so a missed run is caught up and a
// repeated run changes nothing.
import { TournamentModel, TournamentPlayerModel } from "@hype/db";

import { Failures } from "../../lib/failures";
import { currentRoundOf, type TournamentDoc, tournamentOf } from "./common";
import { cutRound, isCountable } from "./cut";
import { fillRound, isDue, openRound } from "./open";
import { payTournament, releasePlayers } from "./payout";

/**
 * After an outage the game servers send what they kept, a minute apart at
 * most. No round is counted before the API was up this long (#4608).
 */
const COUNT_AFTER_UP_MS = 5 * 60_000;

interface RunOptions {
	signal?: AbortSignal;
	/** How long the API has been up; long enough when left out. */
	upMs?: number;
}

export interface TournamentRunResult {
	/** Players told that their tournament was cancelled. */
	cancelled: number;
	/** Rounds counted. */
	counted: number;
	/** Tournaments that ended. */
	ended: number;
	/** Players entered. */
	entered: number;
	/** Rounds opened. */
	opened: number;
	/** Rewards given. */
	paid: number;
	/** Challenge rows given. */
	rows: number;
}

/** Everything that is due for one tournament that is scheduled or running. */
async function step(
	start: TournamentDoc,
	now: Date,
	result: TournamentRunResult,
	{ signal, upMs = COUNT_AFTER_UP_MS }: RunOptions
): Promise<void> {
	let tournament = start;
	// After a long stop several rounds can be due: one after the other.
	for (let i = 0; i < start.rounds.length; i += 1) {
		if (signal?.aborted || tournament.rounds[i]?.cutAt) {
			continue;
		}
		if (isDue(tournament, i, now)) {
			// biome-ignore lint/performance/noAwaitInLoops: rounds follow each other
			if (!(await openRound(tournament, i, now))) {
				return;
			}
			result.opened += 1;
			tournament = await tournamentOf(tournament._id);
		}
		if (currentRoundOf(tournament) !== i || !tournament.rounds[i]?.openedAt) {
			return;
		}
		const filled = await fillRound(tournament, i, now, signal);
		result.entered += filled.entered;
		result.rows += filled.rows;
		if (upMs < COUNT_AFTER_UP_MS || !isCountable(tournament, i, now)) {
			return;
		}
		const cut = await cutRound(tournament, i, now, signal);
		if (!cut) {
			return;
		}
		result.counted += 1;
		if (cut.ended) {
			result.ended += 1;
			return;
		}
		tournament = await tournamentOf(tournament._id);
	}
}

/** Cancelled ones whose players were not told yet. */
async function release(signal?: AbortSignal): Promise<number> {
	const cancelled = await TournamentModel.find(
		{ status: "cancelled" },
		{ name: 1 }
	).lean();
	if (cancelled.length === 0) {
		return 0;
	}
	const waiting = await TournamentPlayerModel.distinct("tournamentId", {
		status: "playing",
		tournamentId: { $in: cancelled.map((t) => t._id) },
	});
	const ids = new Set(waiting.map(String));
	let told = 0;
	for (const tournament of cancelled) {
		if (ids.has(String(tournament._id))) {
			// biome-ignore lint/performance/noAwaitInLoops: one tournament at a time
			told += await releasePlayers(tournament, signal);
		}
	}
	return told;
}

/**
 * A tournament that fails does not hold up the rounds and rewards of the
 * others; the call throws after them, and the next run goes on with it.
 */
export async function runTournaments(
	now = new Date(),
	options: RunOptions = {}
): Promise<TournamentRunResult> {
	const { signal } = options;
	const result: TournamentRunResult = {
		cancelled: 0,
		counted: 0,
		ended: 0,
		entered: 0,
		opened: 0,
		paid: 0,
		rows: 0,
	};
	const live = await TournamentModel.find({
		$or: [
			{ status: "running" },
			{ "rounds.0.startsAt": { $lte: now }, status: "scheduled" },
		],
	}).lean<TournamentDoc[]>();
	const failures = new Failures();
	for (const tournament of live) {
		// biome-ignore lint/performance/noAwaitInLoops: one tournament at a time
		await failures.run(
			{
				action: "tournaments.step_failed",
				tournamentId: String(tournament._id),
			},
			() => step(tournament, now, result, options)
		);
	}
	const told = await failures.run(
		{ action: "tournaments.release_failed" },
		() => release(signal)
	);
	result.cancelled = told ?? 0;
	const ended = await TournamentModel.find({
		rewardsPaidAt: null,
		status: "ended",
	}).lean<TournamentDoc[]>();
	for (const tournament of ended) {
		// biome-ignore lint/performance/noAwaitInLoops: one tournament at a time
		const payout = await failures.run(
			{
				action: "tournaments.payout_failed",
				tournamentId: String(tournament._id),
			},
			() => payTournament(tournament, now, signal)
		);
		result.paid += payout?.paid ?? 0;
	}
	failures.throwIfAny("steps of the tournaments failed");
	return result;
}
