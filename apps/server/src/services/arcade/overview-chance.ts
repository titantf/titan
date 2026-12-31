// The live status of the games of chance on the arcade page (#2044).
import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import { bingoPot } from "@hype/contracts/bingo-rules";
import {
	CasinoSoloRoundModel,
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	CasinoTableStackModel,
	CoinflipModel,
	GiveawayModel,
	LotteryTicketModel,
	RhythmRoundModel,
} from "@hype/db";

import { currentBingoRound } from "../casino/bingo-draw";
import { ensureOpenLottery } from "../casino/lottery";
import { ensureActiveSafe } from "../casino/safe";
import { ensureCurrentRound } from "../coinflip/jackpot";
import { toObjectId } from "../farm/plot";
import { playerRef, profilesByUserIds } from "../stats/player-ref";
import { type OverviewViewer, shared, soonest } from "./overview-part";

type Viewer = OverviewViewer | null;
type Part<Game extends keyof ArcadeOverview> = Promise<
	NonNullable<ArcadeOverview[Game]>
>;

export async function bingoStatus(viewer: Viewer): Part<"bingo"> {
	const round = await shared("bingo", currentBingoRound);
	const seat = viewer
		? await CasinoTableSeatModel.findOne(
				{ roundId: round._id, userId: toObjectId(viewer.id) },
				{ "bingo.number": 1 }
			).lean<{ bingo?: unknown[] }>()
		: null;
	return {
		cards: round.drawn,
		mine: viewer ? (seat?.bingo?.length ?? 0) : null,
		phase: round.phase === "playing" ? "draw" : "sale",
		players: round.seatCount,
		pot: bingoPot(round.coins, round.seatCount).total,
		startsAt: round.startsAt.toISOString(),
	};
}

export const coinflipsStatus = (): Part<"coinflips"> =>
	shared("coinflips", async () => {
		const [open] = await CoinflipModel.aggregate<{
			best: number | null;
			open: number;
		}>([
			{ $match: { ended: false } },
			{ $group: { _id: null, best: { $max: "$coins" }, open: { $sum: 1 } } },
		]);
		return { best: open?.best ?? 0, open: open?.open ?? 0 };
	});

export const giveawaysStatus = (): Part<"giveaways"> =>
	shared("giveaways", async () => {
		const [active] = await GiveawayModel.aggregate<{
			active: number;
			next: Date | null;
			pot: number;
		}>([
			{ $match: { status: "active" } },
			{
				$group: {
					_id: null,
					active: { $sum: 1 },
					next: { $min: "$endsAt" },
					pot: { $sum: "$pot" },
				},
			},
		]);
		return {
			active: active?.active ?? 0,
			nextEndsAt: soonest([active?.next]),
			pot: active?.pot ?? 0,
		};
	});

export async function jackpotStatus(viewer: Viewer): Part<"jackpot"> {
	const round = await shared("jackpot", ensureCurrentRound);
	return {
		coins: round.coins ?? 0,
		drawAt: soonest([round.drawAt]),
		entered: round.participants.some(
			({ userId }) => String(userId) === viewer?.id
		),
		players: round.participants.length,
	};
}

export async function lotteryStatus(viewer: Viewer): Part<"lottery"> {
	const lottery = await shared("lottery", ensureOpenLottery);
	return {
		drawAt: lottery.drawAt.toISOString(),
		mine: viewer
			? await LotteryTicketModel.countDocuments({
					lotteryId: lottery._id,
					userId: toObjectId(viewer.id),
				})
			: null,
		number: lottery.number,
		pot: lottery.pot,
		ticketCount: lottery.ticketCount,
	};
}

export async function safeStatus(): Part<"safe"> {
	const safe = await shared("safe", ensureActiveSafe);
	return {
		attemptCount: safe.attemptCount,
		number: safe.number,
		pot: safe.pot,
		startedAt: safe.startedAt.toISOString(),
	};
}

/* --------------------------------- tables --------------------------------- */

interface TableRow {
	closesAt?: Date | null;
	coins: number;
	seatCount: number;
	startsAt?: Date | null;
}

/**
 * The open rounds of a game over all its tables. `closesAt` of a crash round
 * tells when the rocket crashes, so that one is not even read. The query is
 * awaited in here: Mongoose runs a query again for every `then`, and refuses.
 */
const openRounds = (game: "blackjack" | "crash" | "roulette") =>
	shared(
		game,
		async () =>
			await CasinoTableRoundModel.find(
				{ game, status: "open" },
				game === "crash"
					? { coins: 1, seatCount: 1, startsAt: 1 }
					: { closesAt: 1, coins: 1, seatCount: 1 }
			).lean<TableRow[]>()
	);

const inPlay = (rounds: readonly TableRow[]) => ({
	coins: rounds.reduce((sum, { coins }) => sum + coins, 0),
	players: rounds.reduce((sum, { seatCount }) => sum + seatCount, 0),
});

export const blackjackStatus = async (): Part<"blackjack"> =>
	inPlay(await openRounds("blackjack"));

export async function crashStatus(): Part<"crash"> {
	const rounds = await openRounds("crash");
	const now = new Date();
	return {
		...inPlay(rounds),
		startsAt: soonest(
			rounds.map(({ startsAt }) =>
				startsAt && startsAt > now ? startsAt : null
			)
		),
	};
}

export const pokerStatus = (): Part<"poker"> =>
	shared("poker", async () => ({
		players: await CasinoTableStackModel.countDocuments({ game: "poker" }),
	}));

export async function rouletteStatus(): Part<"roulette"> {
	const rounds = await openRounds("roulette");
	return {
		...inPlay(rounds),
		spinsAt: soonest(rounds.map(({ closesAt }) => closesAt)),
	};
}

/* --------------------------- Mines, Plinko, Slide --------------------------- */

export async function minesStatus(viewer: Viewer): Part<"mines"> {
	const open = viewer
		? await CasinoSoloRoundModel.findOne(
				{ game: "mines", status: "open", userId: toObjectId(viewer.id) },
				{ coins: 1 }
			).lean<{ coins: number }>()
		: null;
	return { mine: open?.coins ?? null };
}

/** The rounds of everybody that the best multiplier is picked from. */
const LAST_ROUNDS = 50;

const bestPay = (game: "plinko" | "slide") =>
	shared(game, async () => {
		const rounds = await CasinoSoloRoundModel.find(
			{ game, status: "settled" },
			{ multiplier: 1 }
		)
			.sort({ number: -1, _id: -1 })
			.limit(LAST_ROUNDS)
			.lean<{ multiplier?: number | null }[]>();
		const best = Math.max(0, ...rounds.map((row) => row.multiplier ?? 0));
		return { best: best || null };
	});

export const plinkoStatus = (): Part<"plinko"> => bestPay("plinko");
export const slideStatus = (): Part<"slide"> => bestPay("slide");

/* ------------------------------ Hold the Beat ------------------------------ */

/** Rounds that count for a best score: played to the end, by a person. */
const PLAYED = {
	outcome: "played",
	status: "settled",
	tooExact: false,
} as const;

/** The best score of the UTC day. Rounds of today also closed today or later. */
const rhythmLeader = () =>
	shared("rhythm", async () => {
		const today = new Date();
		today.setUTCHours(0, 0, 0, 0);
		const top = await RhythmRoundModel.findOne(
			{
				...PLAYED,
				closesAt: { $gte: today },
				score: { $gt: 0 },
				settledAt: { $gte: today },
			},
			{ score: 1, userId: 1 }
		)
			.sort({ score: -1, settledAt: 1 })
			.lean();
		if (!top) {
			return null;
		}
		const id = String(top.userId);
		const [profile] = await profilesByUserIds([id]);
		return profile
			? { id, name: playerRef(profile).name, score: top.score }
			: null;
	});

export async function rhythmStatus(viewer: Viewer): Part<"rhythm"> {
	const [leader, best] = await Promise.all([
		rhythmLeader(),
		viewer
			? RhythmRoundModel.findOne(
					{ ...PLAYED, userId: toObjectId(viewer.id) },
					{ score: 1 }
				)
					.sort({ score: -1 })
					.lean()
			: null,
	]);
	return {
		best: best?.score ?? null,
		leader: leader
			? {
					name: leader.name,
					score: leader.score,
					you: leader.id === viewer?.id,
				}
			: null,
	};
}
