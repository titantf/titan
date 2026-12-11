"use client";

import { Button } from "@hype/ui/components/button";
import { ArrowLeftIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CoinFlip, DailyCoin } from "./art/coin";
import {
	LockerMatchBoard,
	lockerMatchStatus,
} from "./boards/locker-match-board";
import {
	PayloadPushBoard,
	payloadPushStatus,
} from "./boards/payload-push-board";
import { SupplyDropBoard, supplyDropStatus } from "./boards/supply-drop-board";
import { GAMES } from "./games";
import { RewardRows } from "./reward-rows";
import { tierFor } from "./rules/rewards";
import type { GameId, GameMove, PlayView } from "./types";

/** The coin turns for this long before the board shows. */
const FLIP_MS = 950;

function Board({
	play,
	locked,
	onMove,
}: {
	play: PlayView;
	locked: boolean;
	onMove: (move: GameMove) => void;
}) {
	if (play.game === "supply-drop") {
		return (
			<SupplyDropBoard board={play.board} locked={locked} onMove={onMove} />
		);
	}
	if (play.game === "payload-push") {
		return (
			<PayloadPushBoard board={play.board} locked={locked} onMove={onMove} />
		);
	}
	return (
		<LockerMatchBoard board={play.board} locked={locked} onMove={onMove} />
	);
}

function statusOf(play: PlayView): string {
	if (play.game === "supply-drop") {
		return supplyDropStatus(play.board);
	}
	return play.game === "payload-push"
		? payloadPushStatus(play.board)
		: lockerMatchStatus(play.board);
}

/** Before the coin goes in: the rules, and what pressing the button does. */
function ReadyPanel({
	game,
	coins,
	started,
	onStart,
	onClose,
}: {
	game: GameId;
	coins: number;
	started: boolean;
	onStart: () => void;
	onClose: () => void;
}) {
	const info = GAMES[game];
	return (
		<div className="mx-auto grid max-w-2xl items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-8">
			<CoinFlip
				back={game}
				className="mx-auto size-32 sm:size-40"
				flipped={started}
			/>
			<div className="space-y-3">
				<h3 className="font-semibold">How it works</h3>
				<ol className="list-decimal space-y-1 pl-5 text-sm">
					{info.rules.map((rule) => (
						<li key={rule}>{rule}</li>
					))}
				</ol>
				<p className="text-muted-foreground text-sm">
					{started
						? "The coin is in. Setting up the game."
						: `This spends 1 daily coin. You have ${coins}. You always win something: gems and XP, sometimes more.`}
				</p>
				<div className="flex flex-wrap gap-2 pt-1">
					<Button
						className="bg-brand text-brand-foreground hover:bg-brand/85"
						disabled={started || coins < 1}
						onClick={onStart}
						size="lg"
					>
						Put the coin in
					</Button>
					<Button
						disabled={started}
						onClick={onClose}
						size="lg"
						variant="ghost"
					>
						Not now
					</Button>
				</div>
			</div>
		</div>
	);
}

/** What the play paid and where it went. */
function ResultPanel({
	play,
	balances,
	onClose,
}: {
	play: PlayView;
	balances: { gems: number; xp: number };
	onClose: () => void;
}) {
	if (!play.result) {
		return null;
	}
	return (
		<div className="bg-tint mx-auto mt-6 max-w-2xl overflow-hidden rounded-xl">
			<div className="space-y-1 px-4 pt-4 pb-2">
				<p className="text-brand-text text-xs font-semibold">You won</p>
				<h3 className="font-display text-2xl leading-none font-extrabold uppercase">
					{tierFor(play.game, play.result.outcome).label}
				</h3>
			</div>
			<RewardRows balances={balances} rewards={play.result.rewards} />
			<div className="flex flex-wrap items-center gap-3 px-4 pt-2 pb-4">
				<Button onClick={onClose} size="lg">
					Back to the games
				</Button>
				<p className="text-muted-foreground text-xs">
					{GAMES[play.game].name} can be played again tomorrow.
				</p>
			</div>
		</div>
	);
}

/**
 * One game, from the coin to the result. The coin goes in (and flips to the
 * game's side) when the player presses the button; that is the only moment a
 * coin is spent. Every choice after that goes to the server and the board
 * shows what comes back.
 */
export function GameStage({
	game,
	play,
	coins,
	balances,
	pending,
	onStart,
	onMove,
	onClose,
}: {
	game: GameId;
	/** The play of this game, once the server has dealt it. */
	play: PlayView | null;
	coins: number;
	balances: { gems: number; xp: number };
	/** A request is on its way: no input until it is back. */
	pending: boolean;
	onStart: () => void;
	onMove: (move: GameMove) => void;
	onClose: () => void;
}) {
	const [started, setStarted] = useState(false);
	const [flipping, setFlipping] = useState(false);
	const board = useRef<HTMLDivElement>(null);
	const showBoard = play !== null && !flipping;

	useEffect(() => {
		if (!flipping) {
			return;
		}
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const timer = window.setTimeout(
			() => setFlipping(false),
			still ? 0 : FLIP_MS
		);
		return () => window.clearTimeout(timer);
	}, [flipping]);

	// The server said no (the coin is still there): let the player try again.
	useEffect(() => {
		if (started && !(flipping || pending || play)) {
			setStarted(false);
		}
	}, [started, flipping, pending, play]);

	// Keys work at once: put the focus on the first control of the board.
	useEffect(() => {
		if (showBoard) {
			board.current
				?.querySelector<HTMLElement>("[data-autofocus]")
				?.focus({ preventScroll: true });
		}
	}, [showBoard]);

	const info = GAMES[game];
	return (
		<section
			aria-labelledby="game-stage-title"
			className="bg-card overflow-hidden rounded-2xl"
		>
			<header className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-2.5 sm:px-4">
				<Button onClick={onClose} size="sm" variant="ghost">
					<ArrowLeftIcon aria-hidden="true" />
					Games
				</Button>
				<h2
					className="font-display text-[22px] leading-none font-extrabold uppercase"
					id="game-stage-title"
				>
					{info.name}
				</h2>
				<p className="text-muted-foreground ml-auto flex items-center gap-1.5 text-xs">
					<span className="block size-6">
						<DailyCoin emblem={play ? game : "one"} plain />
					</span>
					<span className="sr-only sm:not-sr-only">
						{play ? "Coin spent" : "Costs 1 coin"}
					</span>
				</p>
			</header>
			<div className="px-3 py-6 sm:px-6 sm:py-8">
				{showBoard ? (
					<div ref={board}>
						<Board locked={pending || play.done} onMove={onMove} play={play} />
						<p
							aria-live="polite"
							className="mx-auto mt-5 max-w-2xl text-center text-sm text-balance"
							role="status"
						>
							{statusOf(play)}
						</p>
						{play.done ? (
							<ResultPanel balances={balances} onClose={onClose} play={play} />
						) : null}
					</div>
				) : (
					<ReadyPanel
						coins={coins}
						game={game}
						onClose={onClose}
						onStart={() => {
							setStarted(true);
							setFlipping(true);
							onStart();
						}}
						started={started || play !== null}
					/>
				)}
			</div>
		</section>
	);
}
