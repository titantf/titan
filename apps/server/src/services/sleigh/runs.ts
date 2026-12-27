// Smissmas Sleigh Run: runs from `start` to `finish` and the bests they raise.
//
// The game is open in December only, by the server's clock (UTC): `start`
// refuses outside it. A run that was started in time still counts when it ends
// after midnight on 1 January, for the December it was started in: on the
// boards and in that December's campaign.
//
// `start` issues a run with a route the server picks (the day's own, or a
// fresh random one). `finish` takes where the player steered and what they
// threw, flies it again through the shared engine
// (`@hype/contracts/sleigh-replay`) and stores only what that says. A score in
// the request is never read.
//
// Exactly once: a run closes on `status: "open"`, in the transaction that
// raises the bests and pays the XP, so a repeated finish is a 409.
import type {
	SleighFinishInput,
	SleighFinishResult,
	SleighRunView,
	SleighStartInput,
} from "@hype/contracts/sleigh";
import {
	replaySleigh,
	type SleighReplay,
	type SleighResult,
	sleighMs,
} from "@hype/contracts/sleigh-replay";
import { SLEIGH_LIMITS } from "@hype/contracts/sleigh-rules";
import {
	acceptSleighDay,
	sleighDaySeed,
	sleighSeason,
} from "@hype/contracts/sleigh-season";
import { mongoose, SleighBestModel, SleighRunModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { grantArcadePlay } from "../arcade/play-reward";
import { placeOf, SEASON } from "./board";
import {
	dayClosed,
	replayRejected,
	runExpired,
	runFinished,
	runNotFound,
	runNotYours,
	seasonClosed,
} from "./errors";

type ObjectId = mongoose.Types.ObjectId;

export interface SleighOptions {
	now?: Date;
}

/** A uniformly random route from the platform's CSPRNG. */
const freshSeed = (): number =>
	crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

export async function startSleigh(
	userId: string,
	input: SleighStartInput,
	{ now = new Date() }: SleighOptions = {}
): Promise<SleighRunView> {
	const season = sleighSeason(now);
	if (!season.open) {
		throw seasonClosed(season.opensAt);
	}
	let day: number | null = null;
	if (input.mode === "daily") {
		day = acceptSleighDay(input.day, now);
		if (day === null) {
			throw dayClosed(input.day);
		}
	}
	const run = await SleighRunModel.create({
		day,
		mode: input.mode,
		seed: day === null ? freshSeed() : sleighDaySeed(day),
		startedAt: now,
		userId: new mongoose.Types.ObjectId(userId),
		year: season.year,
	});
	return {
		day,
		id: run._id.toHexString(),
		mode: input.mode,
		seed: run.seed,
		startedAt: run.startedAt.toISOString(),
		year: run.year,
	};
}

type Verdict =
	| Extract<SleighReplay, { ok: true }>
	| { ok: false; reason: string };

/**
 * Why the moves cannot stand, or what they scored: an expired run, a flight
 * longer than the wall time since `start`, or a replay refusal.
 */
function judge(
	run: { seed: number; startedAt: Date },
	moves: SleighFinishInput,
	now: Date
): Verdict {
	const wallMs = now.getTime() - run.startedAt.getTime();
	if (wallMs > SLEIGH_LIMITS.runTtlMs) {
		return { ok: false, reason: "expired" };
	}
	if (sleighMs(moves.ticks) > wallMs + SLEIGH_LIMITS.lateStartMs) {
		return { ok: false, reason: "too-long" };
	}
	return replaySleigh(run.seed, moves);
}

const refusal = (reason: string) =>
	reason === "expired" ? runExpired() : replayRejected(reason);

/**
 * The moment a run counts at in the campaign: now, and the last moment of its
 * December when it was started in time and ends after midnight.
 */
function countsAt({ startedAt }: { startedAt: Date }, now: Date): Date {
	const last = sleighSeason(startedAt).closesAt.getTime() - 1;
	return new Date(Math.min(now.getTime(), last));
}

interface RunKey {
	_id: ObjectId;
	userId: ObjectId;
	year: number;
}

/**
 * Raises the player's best on one board when the run beats it (a tie keeps the
 * earlier run). Two runs that finish at once write the same row, so one
 * transaction runs again and sees the other's result.
 */
async function raiseBest(
	{ _id: runId, userId, year }: RunKey,
	day: number,
	{ delivered, perfect, score }: SleighResult,
	{ now, session }: { now: Date; session: mongoose.ClientSession }
): Promise<boolean> {
	const key = { day, userId, year };
	const held = await SleighBestModel.findOne(key)
		.select({ score: 1 })
		.session(session)
		.lean<{ score: number }>();
	if (score <= (held?.score ?? 0)) {
		return false;
	}
	await SleighBestModel.updateOne(
		key,
		{ $set: { delivered, perfect, reachedAt: now, runId, score } },
		{ session, upsert: true }
	);
	return true;
}

async function bestScore(
	{ userId, year }: RunKey,
	day: number
): Promise<number | null> {
	const row = await SleighBestModel.findOne({ day, userId, year })
		.select({ score: 1 })
		.lean<{ score: number }>();
	return row?.score ?? null;
}

export async function finishSleigh(
	userId: string,
	runId: string,
	input: SleighFinishInput,
	{ now = new Date() }: SleighOptions = {}
): Promise<SleighFinishResult> {
	if (!mongoose.isValidObjectId(runId)) {
		throw runNotFound();
	}
	const run = await SleighRunModel.findById(runId).lean();
	if (!run) {
		throw runNotFound();
	}
	if (run.userId.toHexString() !== userId) {
		throw runNotYours();
	}
	if (run.status === "rejected") {
		// Asked again after a lost answer: the same refusal, never "counted".
		throw refusal(run.rejectedFor ?? "rejected");
	}
	if (run.status !== "open") {
		throw runFinished();
	}
	const verdict = judge(run, input, now);
	if ("reason" in verdict) {
		const closed = await SleighRunModel.updateOne(
			{ _id: run._id, status: "open" },
			{
				$set: {
					finishedAt: now,
					rejectedFor: verdict.reason,
					status: "rejected",
				},
			}
		);
		if (closed.modifiedCount === 0) {
			throw runFinished();
		}
		throw refusal(verdict.reason);
	}
	const { combo, delivered, finished, perfect, score } = verdict;
	const result: SleighResult = { combo, delivered, finished, perfect, score };
	// A free run has no day: it counts on the board of the December only.
	const day = run.day ?? null;
	const paid = await withTransaction(async (session) => {
		const closed = await SleighRunModel.updateOne(
			{ _id: run._id, status: "open" },
			{ $set: { ...result, finishedAt: now, status: "done" } },
			{ session }
		);
		if (closed.modifiedCount === 0) {
			throw runFinished();
		}
		const season = await raiseBest(run, SEASON, result, { now, session });
		const today =
			day !== null && (await raiseBest(run, day, result, { now, session }));
		return {
			newBest: season || today,
			play:
				delivered > 0
					? await grantArcadePlay(
							run.userId,
							{
								action: "delivery",
								finished,
								game: "sleigh",
								ref: { id: run._id, type: "SleighRun" },
								score,
								units: delivered,
							},
							{ countsAt: countsAt(run, now), now, session }
						)
					: null,
		};
	});
	const [seasonBest, dailyBest, seasonPlace, todayPlace] = await Promise.all([
		bestScore(run, SEASON),
		day === null ? null : bestScore(run, day),
		placeOf(run.year, SEASON, userId),
		day === null ? null : placeOf(run.year, day, userId),
	]);
	return {
		...result,
		...paid,
		dailyBest,
		place: { season: seasonPlace, today: todayPlace },
		seasonBest,
	};
}
