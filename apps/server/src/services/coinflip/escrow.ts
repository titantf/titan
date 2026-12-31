// What coinflips, the super jackpot and the casino tables hold while they wait:
// Lucky Coins, taken from the wallet with the entry and paid out with the result
// (#1770). The first two took inventory items before that; what such a game still holds
// is handed out or given back here (../inventory/holds.ts).
import type { mongoose } from "@hype/db";
import { credit, debit, InsufficientFunds } from "@hype/db/lib/wallet";

import { isBeingErased } from "../core/account-data/erasing";
import {
	awardHeldItems,
	type HeldAwardFound,
	type HoldRef,
	releaseHeldItems,
} from "../inventory";
import { CoinflipError } from "./errors";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export interface GameRef {
	refId: Id;
	refType:
		| "Bingo"
		| "Blackjack"
		| "Coinflip"
		| "Crash"
		| "Jackpot"
		| "Mines"
		| "Plinko"
		| "Poker"
		| "Rhythm"
		| "Roulette"
		| "Slide"
		| "VoteBet";
}

/** The ledger reasons of each game (texts in @hype/contracts/ledger). */
const REASONS = {
	Bingo: {
		returned: "casino.bingo.returned",
		stake: "casino.bingo.stake",
		won: "casino.bingo.won",
	},
	Blackjack: {
		returned: "casino.blackjack.returned",
		stake: "casino.blackjack.stake",
		won: "casino.blackjack.won",
	},
	Coinflip: {
		returned: "casino.coinflip.returned",
		stake: "casino.coinflip.stake",
		won: "casino.coinflip.won",
	},
	Crash: {
		returned: "casino.crash.returned",
		stake: "casino.crash.stake",
		won: "casino.crash.won",
	},
	Jackpot: {
		returned: "casino.jackpot.returned",
		stake: "casino.jackpot.stake",
		won: "casino.jackpot.won",
	},
	Mines: {
		returned: "casino.mines.returned",
		stake: "casino.mines.stake",
		won: "casino.mines.won",
	},
	Plinko: {
		returned: "casino.plinko.returned",
		stake: "casino.plinko.stake",
		won: "casino.plinko.won",
	},
	Poker: {
		returned: "casino.poker.returned",
		stake: "casino.poker.stake",
		won: "casino.poker.won",
	},
	Rhythm: {
		returned: "casino.rhythm.returned",
		stake: "casino.rhythm.stake",
		won: "casino.rhythm.won",
	},
	Roulette: {
		returned: "casino.roulette.returned",
		stake: "casino.roulette.stake",
		won: "casino.roulette.won",
	},
	Slide: {
		returned: "casino.slide.returned",
		stake: "casino.slide.stake",
		won: "casino.slide.won",
	},
	VoteBet: {
		returned: "casino.votebet.returned",
		stake: "casino.votebet.stake",
		won: "casino.votebet.won",
	},
} as const;

const entry = (
	game: GameRef,
	what: keyof (typeof REASONS)["Coinflip"],
	session: Session
) => ({
	reason: REASONS[game.refType][what],
	ref: { id: game.refId, type: game.refType },
	session,
});

/**
 * Take the coins a player puts in; throws when the balance is short, and while
 * the account is being deleted: nobody could be paid from the game. The debit
 * writes the profile, which that check needs (../core/account-data/erasing.ts).
 */
export async function stakeCoins(
	game: GameRef,
	userId: Id,
	coins: number,
	session: Session
): Promise<void> {
	try {
		await debit(userId, "luckycoins", coins, entry(game, "stake", session));
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			// biome-ignore lint/style/useErrorCause: `cause` is passed in the options argument
			throw new CoinflipError(
				"INSUFFICIENT",
				"You do not have enough Lucky Coins.",
				400,
				{ cause: error }
			);
		}
		throw error;
	}
	if (await isBeingErased(userId, session)) {
		throw new CoinflipError(
			"DELETION_STARTED",
			"Your account is being deleted.",
			409
		);
	}
}

/** Pay the whole pot to the winner. */
export async function awardCoins(
	game: GameRef,
	winnerId: Id,
	coins: number,
	session: Session
): Promise<void> {
	await credit(winnerId, "luckycoins", coins, entry(game, "won", session));
}

/** Give a player the coins of a game that is not played back. */
export async function returnCoins(
	game: GameRef,
	userId: Id,
	coins: number,
	session: Session
): Promise<void> {
	await credit(userId, "luckycoins", coins, entry(game, "returned", session));
}

/* ----------------------- items of a game from before ----------------------- */

/**
 * Hand every item the game still holds to the winner's inventory. The items
 * the other players staked reach the winner's found-items inbox (`found`).
 */
export function awardStake(
	ref: HoldRef,
	to: { userId: Id; steamId: string },
	session: Session,
	found?: HeldAwardFound
): Promise<string[]> {
	return awardHeldItems(ref, to, session, { found });
}

/** Give every item a cancelled game still holds back to its owner's inventory. */
export function returnStake(ref: HoldRef, session: Session): Promise<number> {
	return releaseHeldItems(ref, session);
}
