// Read-only views of other players: the leaderboard by stars and one
// player's map. Only players who spun at least once are listed or shown;
// another player appears only as a `FortunePlayer` card.
import type {
	FortuneLeaderboard,
	FortunePlayerView,
} from "@hype/contracts/fortune";
import { fortuneMapState } from "@hype/contracts/fortune-board";
import { FORTUNE_RULES, fortuneMap } from "@hype/contracts/fortune-catalog";
import { FortuneBoardModel } from "@hype/db";
import type { Board } from "./board";
import { coreOf, toObjectId } from "./board";
import { fortuneError } from "./errors";
import { cardFor, playerCard, playerCards } from "./players";

const PLAYED = { firstSpinAt: { $ne: null } };

type Ranked = Pick<
	Board,
	| "_id"
	| "firstSpinAt"
	| "mapIndex"
	| "mapsDone"
	| "stars"
	| "steamId"
	| "userId"
>;

const RANKED_FIELDS = {
	firstSpinAt: 1,
	mapIndex: 1,
	mapsDone: 1,
	stars: 1,
	steamId: 1,
	userId: 1,
};

/** The caller's place: boards ahead of them in the leaderboard's order (stars, then age), plus one. */
async function rankOf(board: Ranked): Promise<number> {
	const ahead = await FortuneBoardModel.countDocuments({
		...PLAYED,
		$or: [
			{ stars: { $gt: board.stars } },
			{ _id: { $lt: board._id }, stars: board.stars },
		],
	});
	return ahead + 1;
}

/** The top `leaderboardRows` players by stars, and the caller's own place. */
export async function fortuneLeaderboard(
	userId: string
): Promise<FortuneLeaderboard> {
	const top = await FortuneBoardModel.find(PLAYED, RANKED_FIELDS)
		.sort({ stars: -1, _id: 1 })
		.limit(FORTUNE_RULES.leaderboardRows)
		.lean<Ranked[]>();
	const cards = await playerCards(top);
	const mine = await FortuneBoardModel.findOne(
		{ userId: toObjectId(userId) },
		RANKED_FIELDS
	).lean<Ranked>();
	return {
		me: mine?.firstSpinAt
			? { rank: await rankOf(mine), stars: mine.stars }
			: null,
		rows: top.map((board, i) => ({
			mapId: fortuneMap(board.mapIndex).id,
			player: cardFor(cards, board),
			rank: i + 1,
			stars: board.stars,
		})),
	};
}

/** Another player's map as it stands. Throws PLAYER_NOT_FOUND. */
export async function fortunePlayerView(
	steamId: string
): Promise<FortunePlayerView> {
	const board = await FortuneBoardModel.findOne({
		...PLAYED,
		steamId,
	}).lean<Board>();
	if (!board) {
		throw fortuneError("PLAYER_NOT_FOUND");
	}
	const core = coreOf(board);
	return {
		map: fortuneMapState(core.mapIndex, core.landmarks),
		player: await playerCard(board),
	};
}
