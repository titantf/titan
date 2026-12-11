// One play, the way the server should keep it: the game, a secret seed and
// the list of choices the player sent. The board and the rewards are worked
// out from those three every time, so a play can be replayed and checked, and
// the browser never holds anything it has not earned the right to see.
import type { GameId, GameMove, PlayResult, PlayView } from "../types";
import type { LockerMatchMove } from "./locker-match";
import {
	dealLockerMatch,
	lockerMatchLegal,
	viewLockerMatch,
} from "./locker-match";
import type { PayloadPushMove } from "./payload-push";
import {
	dealPayloadPush,
	payloadPushLegal,
	viewPayloadPush,
} from "./payload-push";
import type { RewardPool } from "./rewards";
import { rollRewards } from "./rewards";
import { streamRng } from "./rng";
import type { SupplyDropMove } from "./supply-drop";
import { dealSupplyDrop, supplyDropLegal, viewSupplyDrop } from "./supply-drop";

const BOARD_STREAM = 0;
const REWARD_STREAM = 1;

interface RecordBase {
	id: string;
	/** Server only. Drawn from a cryptographic source, one per play. */
	seed: number;
}

export type PlayRecord =
	| (RecordBase & { game: "supply-drop"; moves: SupplyDropMove[] })
	| (RecordBase & { game: "payload-push"; moves: PayloadPushMove[] })
	| (RecordBase & { game: "locker-match"; moves: LockerMatchMove[] });

export function startPlay(game: GameId, id: string, seed: number): PlayRecord {
	return { game, id, moves: [], seed };
}

const finish = (
	record: PlayRecord,
	done: boolean,
	outcome: number,
	pool: RewardPool
): { done: boolean; id: string; result: PlayResult | null } => ({
	done,
	id: record.id,
	result: done
		? {
				outcome,
				rewards: rollRewards(
					record.game,
					outcome,
					streamRng(record.seed, REWARD_STREAM),
					pool
				),
			}
		: null,
});

/** What the browser gets: the public board, and the result once it is over. */
export function viewPlay(record: PlayRecord, pool: RewardPool): PlayView {
	const rng = streamRng(record.seed, BOARD_STREAM);
	if (record.game === "supply-drop") {
		const view = viewSupplyDrop(dealSupplyDrop(rng), record.moves);
		return {
			...finish(record, view.done, view.outcome, pool),
			board: view.board,
			game: record.game,
		};
	}
	if (record.game === "payload-push") {
		const view = viewPayloadPush(dealPayloadPush(rng), record.moves);
		return {
			...finish(record, view.done, view.outcome, pool),
			board: view.board,
			game: record.game,
		};
	}
	const view = viewLockerMatch(dealLockerMatch(rng), record.moves);
	return {
		...finish(record, view.done, view.outcome, pool),
		board: view.board,
		game: record.game,
	};
}

/**
 * Adds one choice to a play. Returns null when the choice is not allowed
 * (wrong shape for the game, the play is over, a locker that is open): the
 * server answers 409 and changes nothing.
 */
export function applyMove(
	record: PlayRecord,
	move: GameMove
): PlayRecord | null {
	const rng = streamRng(record.seed, BOARD_STREAM);
	if (record.game === "supply-drop") {
		return "crate" in move && supplyDropLegal(record.moves, move)
			? { ...record, moves: [...record.moves, { crate: move.crate }] }
			: null;
	}
	if (record.game === "payload-push") {
		return "guess" in move &&
			payloadPushLegal(dealPayloadPush(rng), record.moves, move)
			? { ...record, moves: [...record.moves, { guess: move.guess }] }
			: null;
	}
	return "locker" in move &&
		lockerMatchLegal(dealLockerMatch(rng), record.moves, move)
		? { ...record, moves: [...record.moves, { locker: move.locker }] }
		: null;
}
