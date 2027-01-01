// What the coin panel says, worked out from the state the server sent.
import type {
	DailyGamesState,
	GameId,
} from "@hype/contracts/daily-games/types";

export type CoinStatus =
	/** Today's coin is waiting. */
	| { kind: "claim" }
	/** A game was started and not finished. No other can start before it ends. */
	| { game: GameId; kind: "unfinished" }
	/** Today's coin is waiting but the pocket is full: play one first. */
	| { kind: "pocket-full" }
	/** There is a coin and a game left to play today. */
	| { coins: number; kind: "play" }
	/** Every game was played today. Any coin left keeps for tomorrow. */
	| { coins: number; kind: "all-played" }
	/** Claimed and spent: the next coin comes at the reset. */
	| { kind: "empty"; msLeft: number };

export const gamesLeftToday = (state: DailyGamesState): GameId[] =>
	state.games.filter((game) => !game.playedToday).map((game) => game.id);

export function coinStatus(state: DailyGamesState, now: number): CoinStatus {
	const full = state.coins >= state.maxCoins;
	if (!(state.claimedToday || full)) {
		return { kind: "claim" };
	}
	if (state.openPlay) {
		return { game: state.openPlay.game, kind: "unfinished" };
	}
	if (!state.claimedToday) {
		return { kind: "pocket-full" };
	}
	if (gamesLeftToday(state).length === 0) {
		return { coins: state.coins, kind: "all-played" };
	}
	if (state.coins > 0) {
		return { coins: state.coins, kind: "play" };
	}
	return {
		kind: "empty",
		msLeft: Math.max(0, Date.parse(state.nextResetAt) - now),
	};
}

/** Why a game cannot be started right now, or null when it can. */
export function blockedReason(
	state: DailyGamesState,
	game: GameId
): "no-coin" | "played-today" | null {
	if (state.games.find((g) => g.id === game)?.playedToday) {
		return "played-today";
	}
	return state.coins > 0 ? null : "no-coin";
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", {
	timeZone: "UTC",
	weekday: "short",
});

/** "Mon" for a day key ("2026-11-30"). Game days are UTC days. */
export const weekdayOf = (day: string): string =>
	WEEKDAY.format(new Date(`${day}T00:00:00Z`));
