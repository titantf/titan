// A round of a tournament is counted (#108): put its players in order by the
// written tie rule, let the best go on, and give the others their final
// place. It is safe to stop half way and to run twice: who may not go on is
// decided once (`checkedAt`), the order comes from rows that no longer
// change, and a player is only written while they are still in the round and
// the tournament still runs (staff can cancel it meanwhile, #4596).
import { advanceCount, TOURNAMENT_GRACE_MS } from "@hype/contracts/tournaments";
import {
	NotificationModel,
	TournamentModel,
	TournamentPlayerModel,
	UserChallengeModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { skipsOf } from "../progression/seasons/rewards";
import {
	type ObjectId,
	type PlayerDoc,
	type TournamentDoc,
	tournamentHref,
} from "./common";
import { inOrder, type RoundPlayer, scored } from "./rank";

/** Players written per transaction. */
const CHUNK = 200;

export interface CutResult {
	advanced: number;
	/** The tournament is over. */
	ended: boolean;
	entered: number;
}

interface Ranked extends RoundPlayer {
	_id: ObjectId;
}

/** Whether round `i` can be counted: over, and late progress had its time. */
export function isCountable(
	{ rounds, status }: Pick<TournamentDoc, "rounds" | "status">,
	i: number,
	now: Date
): boolean {
	const round = rounds[i];
	return (
		status === "running" &&
		!!round?.openedAt &&
		!round.cutAt &&
		now.getTime() >= round.endsAt.getTime() + TOURNAMENT_GRACE_MS
	);
}

/** Take out who may not go on, once, before anybody is counted. */
async function takeOut(
	{ _id, rounds }: TournamentDoc,
	i: number,
	now: Date
): Promise<void> {
	if (rounds[i]?.checkedAt) {
		return;
	}
	const players = await TournamentPlayerModel.find(
		{ round: i, status: "playing", tournamentId: _id },
		{ steamId: 1, userId: 1 }
	).lean();
	const skips = await skipsOf(
		players.map(({ steamId, userId }) => ({ rank: 0, steamId, userId })),
		now
	);
	const removed = players.filter((p) => skips.has(String(p.userId)));
	await TournamentPlayerModel.updateMany(
		{ _id: { $in: removed.map((p) => p._id) }, status: "playing" },
		{ $set: { status: "removed" } }
	);
	await TournamentModel.updateOne(
		{ _id, [`rounds.${i}.checkedAt`]: null },
		{ $set: { [`rounds.${i}.checkedAt`]: now } }
	);
}

/**
 * Everyone the round is counted for, best first, also those an earlier,
 * stopped run already wrote.
 */
async function rankRound(
	{ _id, rounds }: TournamentDoc,
	i: number
): Promise<Ranked[]> {
	const challengeId = rounds[i]?.challengeId;
	if (!challengeId) {
		throw new Error("the round to count was never opened");
	}
	const [players, rows] = await Promise.all([
		TournamentPlayerModel.find(
			{ round: { $gte: i }, status: { $ne: "removed" }, tournamentId: _id },
			{ enteredAt: 1, results: 1, userId: 1 }
		).lean<Pick<PlayerDoc, "_id" | "enteredAt" | "results" | "userId">[]>(),
		UserChallengeModel.find(
			{ challengeId },
			{ completedAt: 1, progress: 1, userId: 1 }
		).lean(),
	]);
	const rowOf = new Map(rows.map((row) => [String(row.userId), row]));
	return inOrder(
		players.map((player) => {
			const row = rowOf.get(String(player.userId));
			return {
				_id: player._id,
				completedAt: row?.completedAt ?? null,
				enteredAt: player.enteredAt,
				lastRank:
					player.results.find((result) => result.round === i - 1)?.rank ?? null,
				progress: row?.progress ?? 0,
				userId: String(player.userId),
			};
		})
	);
}

/** What a player reads about their round, or null when they did nothing in it. */
function noticeOf(
	{ _id, name, rounds }: TournamentDoc,
	i: number,
	player: Ranked,
	rank: number,
	{
		advanced,
		eligible,
		ended,
	}: { advanced: number; eligible: number; ended: boolean }
) {
	const round = rounds[i]?.name ?? "";
	const base = {
		category: "activity" as const,
		payload: { href: tournamentHref(_id), tournamentId: String(_id) },
		recipientId: player.userId,
	};
	const place = `You took place #${rank.toLocaleString("en-US")} of ${eligible.toLocaleString("en-US")} in the ${round}.`;
	if (rank > advanced) {
		return i === 0 && !scored(player)
			? null
			: {
					...base,
					message: `${place} That is your final place.`,
					title: `You are out of ${name}`,
					type: "tournament.out",
				};
	}
	if (ended) {
		return {
			...base,
			message: "You are the last player left and take first place.",
			title: `You won ${name}`,
			type: "tournament.won",
		};
	}
	const next = rounds[i + 1]?.name ?? "";
	return {
		...base,
		message: `${place} You go on to the ${next}. Its task is on the tournament page.`,
		title: `You are in the ${next} of ${name}`,
		type: "tournament.advanced",
	};
}

/** The new state of one player. */
function changeOf(
	i: number,
	player: Ranked,
	rank: number,
	{ advanced, ended }: { advanced: number; ended: boolean }
) {
	const result = {
		completedAt: player.completedAt,
		progress: player.progress,
		rank,
		round: i,
	};
	if (rank <= advanced) {
		return ended
			? {
					$push: { results: result },
					$set: { place: rank, status: "winner" as const },
				}
			: { $push: { results: result }, $set: { round: i + 1 } };
	}
	// Everyone online is entered, so a player who never scored has no place.
	return i === 0 && !scored(player)
		? { $set: { status: "out" as const } }
		: {
				$push: { results: result },
				$set: { place: rank, status: "out" as const },
			};
}

/** Count round `i`. Null when it was counted or cancelled, or the server is stopping. */
export async function cutRound(
	tournament: TournamentDoc,
	i: number,
	now: Date,
	signal?: AbortSignal
): Promise<CutResult | null> {
	await takeOut(tournament, i, now);
	const ranked = await rankRound(tournament, i);
	const inRound = i === 0 ? ranked.filter(scored) : ranked;
	const eligible = inRound.length;
	const last = i === tournament.rounds.length - 1;
	const advanced = advanceCount({
		eligible,
		finished: inRound.filter((player) => player.completedAt).length,
		keep: tournament.rounds[i]?.keep ?? 0,
		last,
	});
	// One player left wins there and then: a round against nobody is no round.
	const ended = last || advanced <= 1;
	const outcome = { advanced, eligible, ended };
	const winner = ended && advanced === 1 ? ranked[0] : undefined;
	const closing = {
		[`rounds.${i}.advanced`]: advanced,
		[`rounds.${i}.cutAt`]: now,
		[`rounds.${i}.entered`]: eligible,
		...(ended
			? {
					endedAt: now,
					status: "ended" as const,
					winnerId: winner?.userId ?? null,
				}
			: {}),
	};
	// The last places first: the round closes with the news of the best.
	const lastChunk = Math.floor(Math.max(ranked.length - 1, 0) / CHUNK) * CHUNK;
	for (let from = lastChunk; from >= 0; from -= CHUNK) {
		if (signal?.aborted) {
			return null;
		}
		const part = ranked.slice(from, from + CHUNK);
		// biome-ignore lint/performance/noAwaitInLoops: bounded transactions, in order
		const written = await withTransaction(async (session) => {
			// A write in every part, so a cancel at the same moment conflicts with it.
			const { matchedCount } = await TournamentModel.updateOne(
				{ _id: tournament._id, [`rounds.${i}.cutAt`]: null, status: "running" },
				{ $set: from === 0 ? closing : { updatedAt: new Date() } },
				{ session }
			);
			if (matchedCount === 0) {
				return false;
			}
			const open = await TournamentPlayerModel.find(
				{
					_id: { $in: part.map((player) => player._id) },
					round: i,
					status: "playing",
				},
				{ _id: 1 },
				{ session }
			).lean();
			const waiting = new Set(open.map((player) => String(player._id)));
			const todo = part.flatMap((player, at) =>
				waiting.has(String(player._id)) ? [{ player, rank: from + at + 1 }] : []
			);
			if (todo.length === 0) {
				return true;
			}
			await TournamentPlayerModel.bulkWrite(
				todo.map(({ player, rank }) => ({
					updateOne: {
						filter: { _id: player._id, round: i, status: "playing" },
						update: changeOf(i, player, rank, outcome),
					},
				})),
				{ session }
			);
			const notices = todo.flatMap(
				({ player, rank }) =>
					noticeOf(tournament, i, player, rank, outcome) ?? []
			);
			if (notices.length > 0) {
				await NotificationModel.insertMany(notices, { session });
			}
			return true;
		});
		if (!written) {
			return null;
		}
	}
	return { advanced, ended, entered: eligible };
}
