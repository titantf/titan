"use client";

import { Badge } from "@hype/ui/components/badge";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";

import { CoinPanel } from "./coin-panel";
import { GameHub } from "./game-hub";
import { GameStage } from "./game-stage";
import { RewardsDialog } from "./rewards-dialog";
import { WEEKLY_BONUS } from "./rules/rewards";
import { WEEK_SIZE } from "./rules/week";
import { coinStatus } from "./status";
import type {
	DailyGamesState,
	DailyWeek,
	GameId,
	GameMove,
	PlayView,
	Reward,
} from "./types";
import { GAME_IDS } from "./types";
import { WeekBonusDialog } from "./week-bonus-dialog";
import { WeekCard } from "./week-card";

export interface DailyGamesViewProps {
	/** The clock, from the container: the countdown is worked out from it. */
	now: number;
	onClaim: () => void;
	/** The stage of a finished play was closed. */
	onClosePlay: () => void;
	onDismissBonus: () => void;
	onMove: (move: GameMove) => void;
	onStart: (game: GameId) => void;
	/** A request is on its way. */
	pending: boolean;
	/** The play on the table: running, or finished and still shown. */
	play: PlayView | null;
	/** The fixed weekly bonus, to show a visitor who is not signed in. */
	publicBonus?: Reward[];
	/** Null for a visitor who is not signed in. */
	state: DailyGamesState | null;
	/** The weekly bonus that was just paid, for its dialog. */
	weeklyBonus: Reward[] | null;
}

/** What the lobby draws for a visitor who is not signed in. */
const VISITOR = {
	claimedToday: true,
	coins: 0,
	daysInRow: 0,
	games: GAME_IDS.map((id) => ({ id, playedToday: null })),
	maxCoins: 0,
	missedDays: 0,
};

/** An empty week card, for a visitor: the bonus is the fixed part only. */
const visitorWeek = (bonus: Reward[]): DailyWeek => ({
	bonus,
	bonusCosmeticOneIn: WEEKLY_BONUS.cosmeticOneIn,
	completed: 0,
	size: WEEK_SIZE,
	stamps: [],
});

/** The coin, the week and the games: what the page shows between plays. */
function Lobby({
	now,
	state,
	week,
	openPlay,
	pending,
	onClaim,
	onOpen,
}: {
	now: number;
	state: DailyGamesState | null;
	week: DailyWeek;
	openPlay: PlayView | null;
	pending: boolean;
	onClaim: () => void;
	onOpen: (game: GameId) => void;
}) {
	// A visitor sees the same page with nothing claimed and nothing to press.
	const view = state ?? VISITOR;
	return (
		<>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<CoinPanel
					coins={view.coins}
					maxCoins={view.maxCoins}
					onClaim={onClaim}
					pending={pending}
					status={state ? coinStatus(state, now) : null}
				/>
				<WeekCard
					claimedToday={view.claimedToday}
					daysInRow={view.daysInRow}
					missedDays={view.missedDays}
					week={week}
				/>
			</div>
			<GameHub
				claimedToday={view.claimedToday}
				coins={view.coins}
				games={view.games}
				onOpen={onOpen}
				openPlay={openPlay}
				signedIn={state !== null}
			/>
			<p className="text-muted-foreground text-sm">
				Looking for the daily tasks (post, comment, like)? They are on{" "}
				<Link
					className="text-brand-text font-semibold hover:underline"
					href={"/dailies" as Route}
				>
					Daily tasks
				</Link>
				.
			</p>
		</>
	);
}

/**
 * The Daily Games page. It draws what it is given and reports what the
 * player did; it holds no game logic and never decides a result.
 */
export function DailyGamesView({
	now,
	state,
	play,
	pending,
	weeklyBonus,
	publicBonus = [],
	onClaim,
	onStart,
	onMove,
	onClosePlay,
	onDismissBonus,
}: DailyGamesViewProps) {
	// A play that was left unfinished comes back on its stage.
	const [opened, setOpened] = useState<GameId | null>(
		play && !play.done ? play.game : null
	);
	const week = state?.week ?? visitorWeek(publicBonus);
	const closeStage = () => {
		setOpened(null);
		if (play?.done) {
			onClosePlay();
		}
	};
	return (
		<PageContainer className="space-y-6">
			<PageHeader
				actions={<RewardsDialog week={week} />}
				badge={<Badge variant="outline">Free to play</Badge>}
				className="pb-0"
				description="Sign in each day for a daily coin. One coin is one play. No credits are staked and nothing here can be bought."
				title="Daily Games"
			/>
			{state && opened ? (
				<GameStage
					balances={state.balances}
					coins={state.coins}
					game={opened}
					onClose={closeStage}
					onMove={onMove}
					onStart={() => onStart(opened)}
					pending={pending}
					play={play?.game === opened ? play : null}
				/>
			) : (
				<Lobby
					now={now}
					onClaim={onClaim}
					onOpen={setOpened}
					openPlay={play && !play.done ? play : null}
					pending={pending}
					state={state}
					week={week}
				/>
			)}
			{state ? (
				<WeekBonusDialog
					balances={state.balances}
					bonus={weeklyBonus}
					onClose={onDismissBonus}
				/>
			) : null}
		</PageContainer>
	);
}
