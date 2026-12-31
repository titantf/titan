// The stored table of a live trade (#535): reading it and changing it.
//
// Every change is conditional on `rev`. Of two presses at the same moment
// only one is written; the other reads the table again and is applied to
// what it finds (`changeTable`), so nothing is ever lost or done twice.
import {
	isLive,
	type Seat,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import {
	LIVE_TRADE_MESSAGES_KEPT,
	type TradeMessage,
} from "@hype/contracts/live-trades";
import { LiveTradeModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { Effect } from "effect";

import { fromPromise, tryFromPromise } from "../../lib/effect/promise";

import {
	type Id,
	type MarketError,
	marketFail,
	type ObjectId,
	type Session,
	toObjectId,
} from "./common";
import type { Looks } from "./live-trade-looks";

export interface TableRow {
	_id: ObjectId;
	bluId: ObjectId;
	createdAt: Date;
	endedAt?: Date | null;
	/** How the items on the table looked when both sides last saw them. */
	looks: Looks;
	messages: TradeMessage[];
	open: boolean;
	redId: ObjectId;
	rev: number;
	seatedIds: ObjectId[];
	/** When each player's page last reported. */
	seen: Record<Seat, Date>;
	state: TradeState;
	taxPercent: number;
	/** Between the two test accounts (./live-trade-access.ts). */
	test?: boolean | null;
}

/** What a press changes. */
export interface TableChange {
	looks?: Looks;
	/** A new chat line. */
	message?: TradeMessage;
	/** Whose page reported just now, and when. */
	seen?: { at: Date; seat: Seat };
	state: TradeState;
	taxPercent: number;
}

export const seatId = (row: TableRow, seat: Seat): ObjectId =>
	seat === "red" ? row.redId : row.bluId;

/** The seat of this player, null for somebody who is not at the table. */
export function seatOf(row: TableRow, userId: Id): Seat | null {
	if (String(row.redId) === String(userId)) {
		return "red";
	}
	return String(row.bluId) === String(userId) ? "blu" : null;
}

/** An invite keeps only its sender busy; a table in play keeps both. */
export function seatedAt(
	row: Pick<TableRow, "bluId" | "redId">,
	state: TradeState
): ObjectId[] {
	if (state.phase === "invited") {
		return [row.redId];
	}
	return isLive(state) ? [row.redId, row.bluId] : [];
}

export const loadTable = (
	id: Id,
	session?: Session
): Promise<TableRow | null> =>
	LiveTradeModel.findById(toObjectId(id), null, {
		session,
	}).lean<TableRow>();

/** Writes a change, or answers null when the table changed in the meantime. */
export async function saveTable(
	row: TableRow,
	change: TableChange,
	session?: Session
): Promise<TableRow | null> {
	const { looks, message, seen, state, taxPercent } = change;
	const seatedIds = seatedAt(row, state);
	const down = new Set([...state.sides.red.items, ...state.sides.blu.items]);
	return await LiveTradeModel.findOneAndUpdate(
		{ _id: row._id, open: true, rev: row.rev },
		{
			$inc: { rev: 1 },
			...(message
				? {
						$push: {
							messages: {
								$each: [message],
								$slice: -LIVE_TRADE_MESSAGES_KEPT,
							},
						},
					}
				: {}),
			$set: {
				open: seatedIds.length > 0,
				seatedIds,
				state,
				taxPercent,
				...(looks
					? {
							looks: Object.fromEntries(
								Object.entries(looks).filter(([itemId]) => down.has(itemId))
							),
						}
					: {}),
				...(seen ? { [`seen.${seen.seat}`]: seen.at } : {}),
				...(state.endedAt === null ? {} : { endedAt: new Date(state.endedAt) }),
			},
		},
		{ returnDocument: "after", session }
	).lean<TableRow>();
}

/** A unique index refused the write, as a failure Effect code can catch. */
export const isDuplicate = (error: unknown): error is Error =>
	isDuplicateKeyError(error);

export const SEATED_CODE = "LIVE_TRADE_SEATED";

/** `saveTable` with "this player sits at another table" as a failure. */
export const saveTableEffect = (
	row: TableRow,
	change: TableChange,
	session?: Session
): Effect.Effect<TableRow | null, MarketError> =>
	tryFromPromise(() => saveTable(row, change, session), isDuplicate).pipe(
		Effect.catch(() => alreadySeated)
	);

export const alreadySeated = marketFail(
	409,
	SEATED_CODE,
	"You are at another table. Finish or cancel that trade first."
);

/** Times a press is applied again when somebody else was faster. */
const TRIES = 6;

/**
 * Reads the table, asks `step` what changes and writes it. `step` runs again
 * on the newer table when another press came first. Null from `step` changes
 * nothing.
 */
export const changeTable = Effect.fnUntraced(function* <E, R>(
	id: Id,
	step: (row: TableRow) => Effect.Effect<TableChange | null, E, R>
) {
	for (let tries = 0; tries < TRIES; tries += 1) {
		const row = yield* fromPromise(() => loadTable(id));
		if (!row) {
			return yield* tableNotFound;
		}
		const change = yield* step(row);
		if (!change) {
			return row;
		}
		const saved = yield* saveTableEffect(row, change);
		if (saved) {
			return saved;
		}
	}
	return yield* tableBusy;
});

export const tableNotFound = marketFail(
	404,
	"NOT_FOUND",
	"This trade does not exist, or you are not part of it."
);

export const tableBusy = marketFail(
	409,
	"LIVE_TRADE_BUSY",
	"Too much happened at once. Please press it again."
);
