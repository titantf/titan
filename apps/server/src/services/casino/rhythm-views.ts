// What the pages of Hold the Beat (#210) show: the round that runs, a player's
// own rounds, one round with its hit list, and the rounds staff look at.
import type { CursorPage } from "@hype/contracts/pagination";
import type {
	RhythmDetail,
	RhythmFinished,
	RhythmOpen,
	RhythmPlayed,
	RhythmReview,
	RhythmView,
} from "@hype/contracts/rhythm";
import {
	RHYTHM_PAYING_ROUNDS,
	rhythmMatcher,
	scoreRhythm,
} from "@hype/contracts/rhythm-rules";
import { mongoose, RhythmRoundModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { userSummaries } from "./common";
import { CasinoError } from "./errors";
import type { RhythmRow } from "./rhythm";
import { payingRhythmRounds } from "./rhythm-end";
import { unpackRhythm } from "./rhythm-notes";

const openView = (round: RhythmRow, now: Date): RhythmOpen => ({
	bpm: round.bpm,
	coins: round.coins,
	elapsed: Math.max(0, now.getTime() - round.createdAt.getTime()),
	id: String(round._id),
	notes: round.notes.map(unpackRhythm),
});

const playedView = (round: RhythmRow): RhythmPlayed => ({
	bpm: round.bpm,
	capped: round.capped,
	coins: round.coins,
	endedAt: (round.settledAt ?? round.closesAt).toISOString(),
	extra: round.extra,
	good: round.good,
	id: String(round._id),
	missed: round.missed,
	outcome: round.outcome ?? "timeout",
	payout: round.payout,
	perfect: round.perfect,
	score: round.score,
	tooExact: round.tooExact,
});

/**
 * The round that runs and the paying rounds left. `now` is read after both. A
 * visitor has played none, so all of the day's paying rounds are left: with 0
 * the page would show them the payouts of a player who used them up.
 */
export async function getRhythm(userId: string | null): Promise<RhythmView> {
	if (!userId) {
		return { open: null, paying: RHYTHM_PAYING_ROUNDS };
	}
	const id = new mongoose.Types.ObjectId(userId);
	const [open, paying] = await Promise.all([
		RhythmRoundModel.findOne({
			closesAt: { $gte: new Date() },
			status: "open",
			userId: id,
		}).lean<RhythmRow>(),
		payingRhythmRounds(id, new Date()),
	]);
	return { open: open && openView(open, new Date()), paying };
}

const mine = (userId: string, roundId: string) => ({
	_id: new mongoose.Types.ObjectId(roundId),
	userId: new mongoose.Types.ObjectId(userId),
});

/** The result of the round that was just played. */
export async function getFinishedRhythm(
	userId: string,
	roundId: string
): Promise<RhythmFinished> {
	const [round, paying] = await Promise.all([
		RhythmRoundModel.findOne(mine(userId, roundId)).orFail().lean<RhythmRow>(),
		payingRhythmRounds(new mongoose.Types.ObjectId(userId), new Date()),
	]);
	return { paying, round: playedView(round) };
}

const LIST = { notes: 0, presses: 0 } as const;
const NEWEST: [string, -1][] = [
	["createdAt", -1],
	["_id", -1],
];

async function listRounds(
	filter: Record<string, unknown>,
	cursor: string | undefined,
	limit: number
) {
	const rows = await RhythmRoundModel.find({
		$and: [
			filter,
			{ status: { $ne: "open" } },
			cursorFilter(cursor, "createdAt", -1),
		],
	})
		.sort(NEWEST)
		.limit(limit + 1)
		.select(LIST)
		.lean<RhythmRow[]>();
	return cursorPage(rows, limit, (row) => ({ id: row._id, v: row.createdAt }));
}

/** A player's own rounds, newest first. */
export async function getRhythmHistory(
	userId: string,
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<RhythmPlayed>> {
	const { items, nextCursor } = await listRounds(
		{ userId: new mongoose.Types.ObjectId(userId) },
		cursor,
		limit
	);
	return { items: items.map(playedView), nextCursor };
}

/**
 * For staff: all rounds of one player, or without a player the rounds with
 * timing no person can hold.
 */
export async function getRhythmReview(
	player: string | undefined,
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<RhythmReview>> {
	const { items, nextCursor } = await listRounds(
		player
			? { userId: new mongoose.Types.ObjectId(player) }
			: { tooExact: true },
		cursor,
		limit
	);
	const users = await userSummaries(items.map((row) => row.userId));
	return {
		items: items.map((row) => ({
			player: users.get(String(row.userId)) ?? {
				avatar: "",
				id: String(row.userId),
				name: "Deleted player",
				nameColor: "",
				steamId: "",
			},
			round: playedView(row),
			spread: row.spread ?? null,
		})),
		nextCursor,
	};
}

/**
 * One round that is over, with how far off each note was. `userId` is the
 * player who may see it, or null for staff.
 */
export async function getRhythmRound(
	userId: string | null,
	roundId: string
): Promise<RhythmDetail> {
	const round = await RhythmRoundModel.findOne({
		...(userId
			? mine(userId, roundId)
			: { _id: new mongoose.Types.ObjectId(roundId) }),
		status: { $ne: "open" },
	}).lean<RhythmRow>();
	if (!round) {
		throw new CasinoError(404, "ROUND_NOT_FOUND", "There is no such round.");
	}
	const notes = round.notes.map(unpackRhythm);
	const presses = round.presses.map(unpackRhythm);
	const { offsets } = scoreRhythm(notes, presses);
	const match = rhythmMatcher(notes);
	return {
		hits: notes.map((note, i) => ({ ...note, offset: offsets[i] ?? null })),
		loose: presses.filter((press) => !match(press)),
		round: playedView(round),
		spread: round.spread ?? null,
	};
}
