// Mines, Plinko and Slide (#6313): one player against the table, played with
// Lucky Coins. The result of a round is worked out of its seeds before the bet
// (./solo-fair.ts) and its hash is shown at once, so every player has one round
// ready in each game. A bet names that round. Plinko and Slide are over with
// the bet; a round of Mines is played on in solo-mines.ts. Reads are in
// solo-views.ts.
//
// `serverSeed` and `result` never leave the server before a round is over.
import {
	type PlinkoRisk,
	plinkoPays,
	plinkoSlot,
} from "@hype/contracts/plinko-rules";
import { slideWon } from "@hype/contracts/slide-rules";
import type {
	PlaceMinesBetInput,
	PlacePlinkoBetInput,
	PlaceSlideBetInput,
} from "@hype/contracts/solo";
import {
	type SoloGame,
	type SoloTable,
	soloLimitError,
	soloPayout,
} from "@hype/contracts/solo-rules";
import {
	CasinoSoloRoundModel,
	type CasinoSoloStatus,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { awardCoins, type GameRef, stakeCoins } from "../coinflip/escrow";
import { assertNotTradeBanned } from "../core/trade-bans";
import { nextSequence } from "./common";
import { CasinoError, isDuplicateKey } from "./errors";
import { soloNumbers, soloResult } from "./solo-fair";
import { newFairRecord } from "./table-fair";
import type { ObjectId, Session } from "./types";

/** A round that waits for its bet. */
export interface ReadyRow {
	_id: ObjectId;
	createdAt: Date;
	game: SoloGame;
	hash: string;
	number: number;
	publicSeed: string;
	/** Only when the query asks for it. */
	result?: string;
	/** Only when the query asks for it. */
	serverSeed?: string;
	status: CasinoSoloStatus;
	userId: ObjectId;
}

/** A round with a bet. */
export interface SoloRow extends ReadyRow {
	betAt: Date;
	coins: number;
	gems?: number[] | null;
	hit?: number | null;
	mines?: number | null;
	multiplier?: number | null;
	outcome?: string | null;
	payout: number;
	risk?: PlinkoRisk | null;
	settledAt?: Date | null;
	status: Exclude<CasinoSoloStatus, "ready">;
	table: SoloTable;
	target?: number | null;
}

/** What a player bets in each game. */
export interface SoloBets {
	mines: PlaceMinesBetInput;
	plinko: PlacePlinkoBetInput;
	slide: PlaceSlideBetInput;
}

const REF_TYPES = {
	mines: "Mines",
	plinko: "Plinko",
	slide: "Slide",
} as const satisfies Record<SoloGame, GameRef["refType"]>;

export const soloRef = (game: SoloGame, refId: ObjectId): GameRef => ({
	refId,
	refType: REF_TYPES[game],
});

/* -------------------------------- the rounds ------------------------------- */

/**
 * A new round for a player, not stored yet. The number is taken outside of a
 * transaction: everybody counts on the same row, and bets that wait for each
 * other there would be slow. A number that is not used in the end leaves a gap,
 * which hurts nobody.
 */
async function drawRound(game: SoloGame, userId: ObjectId) {
	const number = await nextSequence(`seq:${game}`);
	const record = newFairRecord(number, (serverSeed, publicSeed) =>
		soloResult(game, serverSeed, publicSeed, number)
	);
	return { ...record, createdAt: new Date(), game, number, userId };
}

/** Tries at a first round, when another tab makes one at the same moment. */
const READY_TRIES = 4;

/** The round a player bets on next, made when there is none. */
export async function ensureReadyRound(
	game: SoloGame,
	userId: ObjectId
): Promise<ReadyRow> {
	for (let i = 0; i < READY_TRIES; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each try reads what the last one made
		const ready = await CasinoSoloRoundModel.findOne({
			game,
			status: "ready",
			userId,
		}).lean<ReadyRow>();
		if (ready) {
			return ready;
		}
		try {
			await CasinoSoloRoundModel.create(await drawRound(game, userId));
		} catch (error) {
			if (!isDuplicateKey(error)) {
				throw error;
			}
		}
	}
	throw new Error(`Could not make a round of ${game} ready`);
}

/* --------------------------------- betting -------------------------------- */

const closed = (cause?: unknown) =>
	new CasinoError(
		409,
		"CLOSED",
		"This round is not your next one any more. Your coins were not taken.",
		{ cause }
	);

type OverAtOnce = PlacePlinkoBetInput | PlaceSlideBetInput;

/** What a round pays that is over with its bet, in hundredths. */
function multiplierOf(input: OverAtOnce, result: string): number {
	if ("risk" in input) {
		return plinkoPays(input.risk, plinkoSlot(soloNumbers(result)));
	}
	return slideWon(Number(result), input.target) ? input.target : 0;
}

/** What the bet makes of the round: Mines starts, the others are over. */
function played(input: SoloBets[SoloGame], result: string, now: Date) {
	if ("mines" in input) {
		return { gems: [], payout: 0, status: "open" as const };
	}
	const multiplier = multiplierOf(input, result);
	return {
		multiplier,
		outcome: result,
		payout: soloPayout(input.coins, multiplier),
		settledAt: now,
		status: "settled" as const,
	};
}

/** The bet is taken, played and paid, or nothing happens. */
async function bet(
	game: SoloGame,
	userId: ObjectId,
	input: SoloBets[SoloGame],
	next: Awaited<ReturnType<typeof drawRound>>,
	session: Session
): Promise<void> {
	const now = new Date();
	await assertNotTradeBanned({ userId }, [], now, session);
	const open = await CasinoSoloRoundModel.exists({
		game,
		status: "open",
		userId,
	}).session(session);
	if (open) {
		throw new CasinoError(
			409,
			"ROUND_OPEN",
			"You already have an open round. Play it to the end first."
		);
	}
	const ready = await CasinoSoloRoundModel.findOne({
		game,
		number: input.round,
		status: "ready",
		userId,
	})
		.select("+result")
		.session(session)
		.lean<ReadyRow>();
	if (!ready?.result) {
		throw closed();
	}
	// The debit writes the player's own row, so two bets of one player run one
	// after the other, and the second one finds this round gone.
	await stakeCoins(soloRef(game, ready._id), userId, input.coins, session);
	const { round: _, ...choice } = input;
	const end = played(input, ready.result, now);
	const taken = await CasinoSoloRoundModel.updateOne(
		{ _id: ready._id, status: "ready" },
		{ $set: { ...choice, ...end, betAt: now } },
		{ session }
	);
	if (taken.modifiedCount !== 1) {
		throw closed();
	}
	if (end.payout > 0) {
		await awardCoins(soloRef(game, ready._id), userId, end.payout, session);
	}
	await CasinoSoloRoundModel.create([next], { session });
}

/** Bet on the round the player was shown. It is played once, whatever comes. */
export async function placeSoloBet<Game extends SoloGame>(
	game: Game,
	userId: string,
	input: SoloBets[Game]
): Promise<void> {
	const problem = soloLimitError(game, input.table, input.coins);
	if (problem) {
		throw new CasinoError(400, "BET_LIMIT", problem);
	}
	const id = new mongoose.Types.ObjectId(userId);
	const next = await drawRound(game, id);
	try {
		await withTransaction((session) => bet(game, id, input, next, session));
	} catch (error) {
		throw isDuplicateKey(error) ? closed(error) : error;
	}
}
