// The leaderboard of each arcade game (#474): who won or built the most, from
// the results the server stored itself. Nobody is hidden: private profiles
// and banned accounts are listed as on every other board (./player-ref). A
// winner whose site profile is gone has no player card and is left out.
//
// Coinflips and pots are counted over every finished round, so the route
// caches a board and serves the last one while the next is worked out
// (./cache); farm, climb and fortune read their top rows from an index.
import {
	ARCADE_BOARD_ROWS,
	type ArcadeBoardGame,
	type ArcadeGameBoard,
	type ArcadePotGame,
} from "@hype/contracts/arcade-boards";
import type { ClimbClass } from "@hype/contracts/climb";
import { fortuneMap } from "@hype/contracts/fortune-catalog";
import type { PlayerRef } from "@hype/contracts/stats";
import {
	ClimbBestModel,
	CoinflipModel,
	FarmPlotModel,
	FortuneBoardModel,
	JackpotModel,
	LotteryModel,
	type mongoose,
	SafeModel,
} from "@hype/db";

import { ALL_TIME } from "../climb/runs";
import { coinflipsPlayed, WON } from "./casino-leaderboard";
import {
	addNameTags,
	assignRanks,
	type ProfileLean,
	playerRef,
	profilesByUserIds,
} from "./player-ref";

type Id = mongoose.Types.ObjectId;

/** The figures of each player with their card, ranked in the given order. */
async function ranked<Best extends { userId: Id }, Figures extends object>(
	best: Best[],
	figures: (row: Best) => Figures
): Promise<(Figures & { player: PlayerRef; rank: number })[]> {
	const profiles = new Map(
		(await profilesByUserIds(best.map((row) => String(row.userId)))).map(
			(profile) => [String(profile.userId), profile]
		)
	);
	const cards: { player: PlayerRef; profile: ProfileLean }[] = [];
	const rows = best.flatMap((row) => {
		const profile = profiles.get(String(row.userId));
		if (!profile) {
			return [];
		}
		const player = playerRef(profile);
		cards.push({ player, profile });
		return [{ ...figures(row), player, rank: 0 }];
	});
	await addNameTags(cards);
	return assignRanks(rows);
}

/* -------------------------------- coinflips ------------------------------- */

/** Most finished coinflips won, then the older account. */
async function coinflips() {
	const best = await CoinflipModel.aggregate<{ userId: Id; wins: number }>([
		// Both fields are in one index: no coinflip is read for the count.
		{ $match: { ended: true, winnerId: WON } },
		{ $group: { _id: "$winnerId", wins: { $sum: 1 } } },
		{ $sort: { wins: -1, _id: 1 } },
		{ $limit: ARCADE_BOARD_ROWS },
		{ $project: { _id: 0, userId: "$_id", wins: 1 } },
	]);
	const played = await coinflipsPlayed(best.map((row) => row.userId));
	return await ranked(best, ({ userId, wins }) => ({
		losses: Math.max(0, (played.get(String(userId)) ?? 0) - wins),
		wins,
	}));
}

/* --------------------------------- jackpot -------------------------------- */

interface JackpotBest {
	coins: number;
	itemsCents: number;
	userId: Id;
	wins: number;
}

/**
 * Most rounds won, then the most coins, then the older account. Rounds were
 * played with items before Lucky Coins (#1770): their value stays apart.
 */
async function jackpot() {
	const best = await JackpotModel.aggregate<JackpotBest>([
		{ $match: { ended: true, winnerId: WON } },
		{
			$group: {
				_id: "$winnerId",
				coins: { $sum: "$coins" },
				itemsCents: { $sum: "$sum" },
				wins: { $sum: 1 },
			},
		},
		{ $sort: { wins: -1, coins: -1, _id: 1 } },
		{ $limit: ARCADE_BOARD_ROWS },
		{ $project: { _id: 0, coins: 1, itemsCents: 1, userId: "$_id", wins: 1 } },
	]);
	return await ranked(best, ({ coins, itemsCents, wins }) => ({
		coins,
		itemsCents,
		wins,
	}));
}

/* ------------------------------ lottery, safe ----------------------------- */

interface PotBest {
	bestCents: number | null;
	totalCents: number;
	userId: Id;
	wins: number;
}

/** Most pots won, then the higher total, then the older account. */
const potStages = (status: string): mongoose.PipelineStage[] => [
	{ $match: { status, winnerId: WON } },
	{
		$group: {
			_id: "$winnerId",
			bestCents: { $max: "$pot" },
			totalCents: { $sum: "$pot" },
			wins: { $sum: 1 },
		},
	},
	{ $sort: { wins: -1, totalCents: -1, _id: 1 } },
	{ $limit: ARCADE_BOARD_ROWS },
	{
		$project: {
			_id: 0,
			bestCents: 1,
			totalCents: 1,
			userId: "$_id",
			wins: 1,
		},
	},
];

/** The winners of each pot game, from its finished rounds. */
const POT_WINNERS: Readonly<Record<ArcadePotGame, () => Promise<PotBest[]>>> = {
	breakthesafe: () => SafeModel.aggregate<PotBest>(potStages("unlocked")),
	lottery: () => LotteryModel.aggregate<PotBest>(potStages("drawn")),
};

const pots = async (game: ArcadePotGame) =>
	await ranked(
		await POT_WINNERS[game](),
		({ bestCents, totalCents, wins }) => ({
			bestCents: bestCents ?? 0,
			totalCents,
			wins,
		})
	);

/* -------------------------- farm, climb, fortune -------------------------- */

/** Most crops collected; every harvest is paid once by the farm service. */
async function farm() {
	const best = await FarmPlotModel.find({ harvests: { $gt: 0 } })
		.sort({ harvests: -1, _id: 1 })
		.limit(ARCADE_BOARD_ROWS)
		.select({ harvests: 1, userId: 1 })
		.lean<{ harvests: number; userId: Id }[]>();
	return await ranked(best, ({ harvests }) => ({ harvests }));
}

/**
 * The best floor of all time, the sooner run first. A floor is what the
 * server's own replay of the run says, never the number the browser sent.
 */
async function climb() {
	const best = await ClimbBestModel.find({ day: ALL_TIME })
		.sort({ floor: -1, reachedAt: 1 })
		.limit(ARCADE_BOARD_ROWS)
		.select({ cls: 1, floor: 1, reachedAt: 1, userId: 1 })
		.lean<{ cls: ClimbClass; floor: number; reachedAt: Date; userId: Id }[]>();
	return await ranked(best, ({ cls, floor, reachedAt }) => ({
		cls,
		floor,
		reachedAt: reachedAt.toISOString(),
	}));
}

/** Most stars, then the older board, as in the game's own list. */
async function fortune() {
	const best = await FortuneBoardModel.find({ stars: { $gt: 0 } })
		.sort({ stars: -1, _id: 1 })
		.limit(ARCADE_BOARD_ROWS)
		.select({ mapIndex: 1, mapsDone: 1, stars: 1, userId: 1 })
		.lean<
			{ mapIndex: number; mapsDone: number; stars: number; userId: Id }[]
		>();
	return await ranked(best, ({ mapIndex, mapsDone, stars }) => ({
		map: fortuneMap(mapIndex).name,
		mapsDone,
		stars,
	}));
}

/** The top 100 of one arcade game. */
export async function arcadeGameBoard(
	game: ArcadeBoardGame
): Promise<ArcadeGameBoard> {
	switch (game) {
		case "climb":
			return { game, items: await climb() };
		case "coinflips":
			return { game, items: await coinflips() };
		case "farm":
			return { game, items: await farm() };
		case "fortune":
			return { game, items: await fortune() };
		case "jackpot":
			return { game, items: await jackpot() };
		default:
			return { game, items: await pots(game) };
	}
}
