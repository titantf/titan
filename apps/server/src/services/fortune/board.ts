// A player's board: load (created on first use), the core the pure rules work
// on, and the one conditional write every board change goes through. The
// rules live in @hype/contracts/fortune-board; nothing here decides a result.
import type { FortuneBoardCore } from "@hype/contracts/fortune-board";
import {
	fortuneCatchUp,
	fortuneNewBoard,
	fortuneStars,
} from "@hype/contracts/fortune-board";
import { FORTUNE_LANDMARKS_PER_MAP } from "@hype/contracts/fortune-catalog";
import { FortuneBoardModel, mongoose, ProfileModel } from "@hype/db";

import { fortuneError } from "./errors";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

export interface StoredPending {
	bet: number;
	crates: number[];
	expiresAt: Date;
	id: ObjectId;
	kind: "attack" | "raid";
	opened: number[];
	startedAt: Date;
	stash: number;
	targetId: ObjectId;
}

export interface Board {
	_id: ObjectId;
	checkInDay: string;
	coins: number;
	firstSpinAt: Date | null;
	hitsUnread: number;
	landmarks: { damaged: boolean; stage: number }[];
	lastHitAt: Date | null;
	lastSpinAt: Date | null;
	mapIndex: number;
	mapsDone: number;
	pending: StoredPending | null;
	shields: number;
	spins: number;
	spinsAt: Date;
	stars: number;
	steamId: string;
	userId: ObjectId;
	v: number;
}

export const toObjectId = (id: string | ObjectId): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/**
 * The part of a board the pure rules read and write, moved on to the next map
 * when it waits on a map that became playable (saved with the next change).
 */
export function coreOf(board: Board): FortuneBoardCore {
	const landmarks = Array.from(
		{ length: FORTUNE_LANDMARKS_PER_MAP },
		(_, i) => ({
			damaged: board.landmarks[i]?.damaged ?? false,
			stage: board.landmarks[i]?.stage ?? 0,
		})
	);
	return fortuneCatchUp({
		checkInDay: board.checkInDay || null,
		coins: board.coins,
		landmarks,
		mapIndex: board.mapIndex,
		mapsDone: board.mapsDone,
		shields: board.shields,
		spins: { at: board.spinsAt.getTime(), count: board.spins },
	});
}

/** `$set` fields for a core, with the stars the leaderboard sorts by. */
export const coreFields = (core: FortuneBoardCore) => ({
	checkInDay: core.checkInDay ?? "",
	coins: core.coins,
	landmarks: core.landmarks.map(({ damaged, stage }) => ({ damaged, stage })),
	mapIndex: core.mapIndex,
	mapsDone: core.mapsDone,
	shields: core.shields,
	spins: core.spins.count,
	spinsAt: new Date(core.spins.at),
	stars: fortuneStars(core.mapIndex, core.landmarks),
});

/** Fields a fresh board is inserted with (a full tank, the first map). */
const newBoardFields = (steamId: string, now: Date) => ({
	...coreFields(fortuneNewBoard(now.getTime())),
	steamId,
});

/** A board as it would be created, without writing it. */
function freshBoard(userId: ObjectId, steamId: string, now: Date): Board {
	return {
		_id: new mongoose.Types.ObjectId(),
		firstSpinAt: null,
		hitsUnread: 0,
		lastHitAt: null,
		lastSpinAt: null,
		pending: null,
		userId,
		v: 0,
		...newBoardFields(steamId, now),
	};
}

async function steamIdOf(
	userId: ObjectId,
	session?: Session
): Promise<string | null> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ steamId: 1 },
		session ? { session } : {}
	).lean<{ steamId?: string }>();
	return profile?.steamId || null;
}

/** The board of a user, created on first use. Throws PROFILE_NOT_FOUND. */
export async function loadBoard(
	userId: ObjectId,
	session: Session,
	now: Date
): Promise<Board> {
	const existing = await FortuneBoardModel.findOne(
		{ userId },
		{},
		{ session }
	).lean<Board>();
	if (existing) {
		return existing;
	}
	const steamId = await steamIdOf(userId, session);
	if (!steamId) {
		throw fortuneError("PROFILE_NOT_FOUND");
	}
	const created = await FortuneBoardModel.findOneAndUpdate(
		{ userId },
		{ $setOnInsert: { ...newBoardFields(steamId, now), userId } },
		{ returnDocument: "after", session, upsert: true }
	).lean<Board>();
	if (!created) {
		throw fortuneError("FORTUNE_BUSY");
	}
	return created;
}

/** A read-only board (none written): what a player who never played sees. Null without a profile. */
export async function peekBoard(
	userId: ObjectId,
	now: Date,
	session?: Session
): Promise<Board | null> {
	const existing = await FortuneBoardModel.findOne(
		{ userId },
		{},
		session ? { session } : {}
	).lean<Board>();
	if (existing) {
		return existing;
	}
	const steamId = await steamIdOf(userId, session);
	return steamId ? freshBoard(userId, steamId, now) : null;
}

export interface BoardChanges {
	$inc?: Record<string, number>;
	$set?: Record<string, unknown>;
}

/**
 * Write a board change, conditional on the version that was read (and any
 * extra `guard`). Inside the caller's transaction a concurrent writer
 * surfaces as a write conflict that `withTransaction` retries; a stale
 * version is FORTUNE_BUSY. Returns the board after the change.
 */
export async function saveBoard(
	board: Pick<Board, "_id" | "v">,
	changes: BoardChanges,
	session: Session,
	guard: Record<string, unknown> = {}
): Promise<Board> {
	const after = await FortuneBoardModel.findOneAndUpdate(
		{ ...guard, _id: board._id, v: board.v },
		{
			...(changes.$set ? { $set: changes.$set } : {}),
			$inc: { ...changes.$inc, v: 1 },
		},
		{ returnDocument: "after", session }
	).lean<Board>();
	if (!after) {
		throw fortuneError("FORTUNE_BUSY");
	}
	return after;
}

/** Saves a board's new core (plus any other fields) in one conditional write. */
export const saveCore = (
	board: Board,
	core: FortuneBoardCore,
	session: Session,
	extra: BoardChanges = {},
	guard: Record<string, unknown> = {}
): Promise<Board> =>
	saveBoard(
		board,
		{ $inc: extra.$inc, $set: { ...coreFields(core), ...extra.$set } },
		session,
		guard
	);
