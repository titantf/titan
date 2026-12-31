"use client";

import type {
	ArcadeOverview,
	ArcadeOverviewGame,
} from "@hype/contracts/arcade-overview";
import { Skeleton } from "@hype/ui/components/skeleton";

import { useArcadeOverview } from "./overview-provider";
import {
	bingoStatus,
	blackjackStatus,
	coinflipsStatus,
	crashStatus,
	giveawaysStatus,
	jackpotStatus,
	lotteryStatus,
	minesStatus,
	plinkoStatus,
	pokerStatus,
	rhythmStatus,
	rouletteStatus,
	safeStatus,
	slideStatus,
} from "./status-chance";
import {
	climbStatus,
	dailyStatus,
	farmStatus,
	fishingStatus,
	fortuneStatus,
	mineStatus,
	sleighStatus,
} from "./status-open";
import type { GameStatus } from "./status-parts";

type StatusOf = {
	[Game in ArcadeOverviewGame]: (
		part: NonNullable<ArcadeOverview[Game]>
	) => GameStatus;
};

const STATUS: StatusOf = {
	bingo: bingoStatus,
	blackjack: blackjackStatus,
	climb: climbStatus,
	coinflips: coinflipsStatus,
	crash: crashStatus,
	daily: dailyStatus,
	farm: farmStatus,
	fishing: fishingStatus,
	fortune: fortuneStatus,
	giveaways: giveawaysStatus,
	jackpot: jackpotStatus,
	lottery: lotteryStatus,
	mine: mineStatus,
	mines: minesStatus,
	plinko: plinkoStatus,
	poker: pokerStatus,
	rhythm: rhythmStatus,
	roulette: rouletteStatus,
	safe: safeStatus,
	sleigh: sleighStatus,
	slide: slideStatus,
};

/** A game's status in words; a game without one says so. */
export function gameStatus<Game extends ArcadeOverviewGame>(
	game: Game,
	overview: ArcadeOverview
): GameStatus {
	const part = overview[game];
	return part
		? STATUS[game](part)
		: { hint: "Its status is not available right now." };
}

/** The live part of a game's card: one large value and the facts below it. */
export function StatusView({ big, hint, line }: GameStatus) {
	return (
		<>
			{big ? (
				<p className="flex min-h-8 flex-wrap items-baseline gap-x-2 font-mono font-semibold text-2xl tabular-nums">
					{big}
				</p>
			) : (
				<p className="flex min-h-8 items-center font-medium text-sm">{hint}</p>
			)}
			{line ? (
				<p className="wrap-anywhere text-muted-foreground text-xs first-letter:uppercase [&>*:not(:last-child)]:after:content-['_·_']">
					{line}
				</p>
			) : null}
		</>
	);
}

export function HubStatus({ game }: { game: ArcadeOverviewGame }) {
	const { failed, overview } = useArcadeOverview();
	if (overview) {
		return <StatusView {...gameStatus(game, overview)} />;
	}
	return failed ? (
		<StatusView hint="Its status is not available right now." />
	) : (
		<Skeleton className="h-8 w-32" />
	);
}
