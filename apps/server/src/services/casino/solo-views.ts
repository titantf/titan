// What the pages of Mines, Plinko and Slide show (#6313): the next round with
// its hash, the open one, past rounds and the fairness check. The rows are read
// without their secret fields. Where the mines were comes from `outcome`, which
// is written when a round ends.

import { minesMultiplier } from "@hype/contracts/mines-rules";
import type { CursorPage } from "@hype/contracts/pagination";
import { plinkoSlot } from "@hype/contracts/plinko-rules";
import type {
	MinesRound,
	PlinkoRound,
	SlideRound,
	SoloNext,
	SoloVerification,
} from "@hype/contracts/solo";
import type { SoloGame } from "@hype/contracts/solo-rules";
import { CasinoSoloRoundModel, mongoose } from "@hype/db";

import { NUMBER_DESC, numberCursorFilter, numberCursorPage } from "./common";
import { ensureReadyRound, type SoloRow } from "./solo";
import { minesLayout, soloNumbers, soloResult } from "./solo-fair";
import { tableHash } from "./table-fair";

/** A player's rounds in the row of last results. */
const LAST_SHOWN = 20;

/** A round that is over, one way or the other. */
const OVER = {
	status: { $in: ["settled" as const, "refunded" as const] },
};

interface SoloRounds {
	mines: MinesRound;
	plinko: PlinkoRound;
	slide: SlideRound;
}

export interface SoloView<Game extends SoloGame> {
	last: SoloRounds[Game][];
	next: SoloNext | null;
	open: SoloRounds[Game] | null;
}

/* ---------------------------------- rounds -------------------------------- */

const base = (row: SoloRow) => ({
	coins: row.coins,
	createdAt: row.betAt.toISOString(),
	hash: row.hash,
	number: row.number,
	payout: row.payout,
	publicSeed: row.publicSeed,
	settledAt: row.settledAt?.toISOString() ?? null,
	status: row.status,
	table: row.table,
});

function minesRound(row: SoloRow): MinesRound {
	const gems = row.gems ?? [];
	const mines = row.mines ?? 0;
	return {
		...base(row),
		gems,
		hit: row.hit ?? null,
		layout: row.outcome ? minesLayout(row.outcome, mines) : null,
		mines,
		multiplier: row.multiplier ?? minesMultiplier(mines, gems.length),
	};
}

function plinkoRound(row: SoloRow): PlinkoRound {
	const path = soloNumbers(row.outcome ?? "");
	return {
		...base(row),
		multiplier: row.multiplier ?? 0,
		path,
		risk: row.risk ?? "low",
		slot: plinkoSlot(path),
	};
}

const slideRound = (row: SoloRow): SlideRound => ({
	...base(row),
	result: Number(row.outcome),
	target: row.target ?? 0,
});

const ROUNDS: { [Game in SoloGame]: (row: SoloRow) => SoloRounds[Game] } = {
	mines: minesRound,
	plinko: plinkoRound,
	slide: slideRound,
};

/* ---------------------------------- views --------------------------------- */

/** A game as its page shows it. A visitor has no rounds. */
export async function getSoloView<Game extends SoloGame>(
	game: Game,
	viewerId: string | null
): Promise<SoloView<Game>> {
	if (!viewerId) {
		return { last: [], next: null, open: null };
	}
	const userId = new mongoose.Types.ObjectId(viewerId);
	// Before the last rounds: a round that ends in between is in both, not lost.
	const open = await CasinoSoloRoundModel.findOne({
		game,
		status: "open",
		userId,
	}).lean<SoloRow>();
	const [last, next] = await Promise.all([
		CasinoSoloRoundModel.find({ ...OVER, game, userId })
			.sort(NUMBER_DESC)
			.limit(LAST_SHOWN)
			.lean<SoloRow[]>(),
		open ? null : ensureReadyRound(game, userId),
	]);
	const round = ROUNDS[game];
	return {
		last: last.map((row) => round(row)),
		next: next && {
			hash: next.hash,
			number: next.number,
			publicSeed: next.publicSeed,
		},
		open: open && round(open),
	};
}

async function getPage<Game extends SoloGame>(
	game: Game,
	filter: Record<string, unknown>,
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<SoloRounds[Game]>> {
	const rows = await CasinoSoloRoundModel.find({
		...filter,
		game,
		...numberCursorFilter(cursor),
	})
		.sort(NUMBER_DESC)
		.limit(limit + 1)
		.lean<SoloRow[]>();
	return numberCursorPage(rows, limit, (page) =>
		page.map((row) => ROUNDS[game](row))
	);
}

/** The rounds of everybody that were played to the end, newest first. */
export const getSoloHistory = <Game extends SoloGame>(
	game: Game,
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<SoloRounds[Game]>> =>
	getPage(game, { status: "settled" }, cursor, limit);

/** A player's own rounds that are over, also those given back. */
export const getOwnSoloRounds = <Game extends SoloGame>(
	game: Game,
	userId: string,
	cursor: string | undefined,
	limit: number
): Promise<CursorPage<SoloRounds[Game]>> =>
	getPage(
		game,
		{ ...OVER, userId: new mongoose.Types.ObjectId(userId) },
		cursor,
		limit
	);

/** The seeds of a round that is over, its result and hash worked out again. */
export async function verifySoloRound(
	game: SoloGame,
	number: number
): Promise<SoloVerification | null> {
	const row = await CasinoSoloRoundModel.findOne({ ...OVER, game, number })
		.select("+serverSeed +result")
		.lean<SoloRow>();
	if (!(row?.serverSeed && row.result)) {
		return null;
	}
	const { hash, publicSeed, result, serverSeed } = row;
	const computedResult = soloResult(game, serverSeed, publicSeed, number);
	const computedHash = tableHash(
		serverSeed,
		publicSeed,
		number,
		computedResult
	);
	return {
		computedHash,
		computedResult,
		game,
		hash,
		matches: computedHash === hash && computedResult === result,
		mines: row.mines ?? null,
		number,
		publicSeed,
		result,
		serverSeed,
		settledAt: (row.settledAt ?? row.betAt).toISOString(),
		table: row.table,
	};
}
