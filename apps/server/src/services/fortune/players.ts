// Other players as this game shows them: Steam id, name, avatar and level,
// nothing else (no e-mail, IP or session data ever leaves here).
import type { FortunePlayer } from "@hype/contracts/fortune";
import { fortuneLevel } from "@hype/contracts/fortune-board";

import { loadProfileCards } from "../core/user-cards";
import type { Board, Session } from "./board";

type CardBoard = Pick<Board, "mapsDone" | "steamId" | "userId">;

/** Player cards of some boards, by user id string. */
export async function playerCards(
	boards: readonly CardBoard[],
	session?: Session
): Promise<Map<string, FortunePlayer>> {
	const cards = await loadProfileCards(
		boards.map((b) => b.userId),
		{ session }
	);
	const out = new Map<string, FortunePlayer>();
	for (const board of boards) {
		const card = cards.get(String(board.userId));
		out.set(String(board.userId), {
			avatarUrl: card?.avatar ?? "",
			level: fortuneLevel(board.mapsDone),
			name: card?.name ?? "",
			steamId: board.steamId,
		});
	}
	return out;
}

/** A board's card from `playerCards`, with an empty name and avatar when it has no profile. */
export const cardFor = (
	cards: ReadonlyMap<string, FortunePlayer>,
	board: CardBoard
): FortunePlayer =>
	cards.get(String(board.userId)) ?? {
		avatarUrl: "",
		level: fortuneLevel(board.mapsDone),
		name: "",
		steamId: board.steamId,
	};

/** The card of one board. */
export const playerCard = async (
	board: CardBoard,
	session?: Session
): Promise<FortunePlayer> =>
	cardFor(await playerCards([board], session), board);
