"use client";

import { tierFor } from "@hype/contracts/daily-games/rewards";
import type {
	GameId,
	GameToday,
	PlayView,
} from "@hype/contracts/daily-games/types";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import { CheckIcon } from "lucide-react";
import { CurrencyAmount } from "@/components/core/currency-amount";

import { DailyCoin } from "./art/coin";
import { GameScene } from "./game-scene";
import { GAMES, topGems } from "./games";
import { RewardWords } from "./reward-words";

/** Why the Play button of a card is off, in the player's words. */
export type HubBlock =
	"claim-first" | "no-coin" | "other-game-open" | "signed-out" | null;

const BLOCK_TEXT: Record<Exclude<HubBlock, null>, string> = {
	"claim-first": "Claim today's coin to play.",
	"no-coin": "No coin left today.",
	"other-game-open": "Finish the game you started first.",
	"signed-out": "Sign in to play.",
};

function GameCard({
	game,
	block,
	resume,
	onOpen,
}: {
	game: GameToday;
	block: HubBlock;
	/** This game has a play that was started and not finished. */
	resume: boolean;
	onOpen: (game: GameId) => void;
}) {
	const info = GAMES[game.id];
	const played = game.playedToday;
	const titleId = `game-${game.id}-title`;
	return (
		<li>
			<article
				aria-labelledby={titleId}
				className="flex h-full flex-col overflow-hidden rounded-2xl bg-card"
			>
				<GameScene className="aspect-[2/1] sm:aspect-[16/9]" game={game.id} />
				<div className="flex flex-1 flex-col gap-2 p-4">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h3
							className="font-display font-extrabold text-[22px] uppercase leading-none"
							id={titleId}
						>
							{info.name}
						</h3>
						{played ? (
							<Badge className="text-success" variant="outline">
								<CheckIcon aria-hidden="true" />
								Played today
							</Badge>
						) : null}
					</div>
					<p className="text-muted-foreground text-sm">{info.pitch}</p>
					<p className="text-muted-foreground text-xs">
						{info.time} · {info.decides} · up to{" "}
						<CurrencyAmount amount={topGems(game.id)} currency="gems" />
					</p>
					<div className="mt-auto pt-2">
						{played ? (
							<p className="text-sm">
								<span className="font-semibold">
									{tierFor(game.id, played.outcome).label}:
								</span>{" "}
								<RewardWords rewards={played.rewards} />. Again tomorrow.
							</p>
						) : (
							<div className="flex flex-wrap items-center gap-x-3 gap-y-2">
								<Button
									className="max-sm:h-11"
									disabled={block !== null && !resume}
									onClick={() => onOpen(game.id)}
									size="lg"
								>
									{resume ? "Continue" : "Play"}
									<span className="sr-only"> {info.name}</span>
								</Button>
								{block && !resume ? (
									<span className="text-muted-foreground text-xs">
										{BLOCK_TEXT[block]}
									</span>
								) : (
									<span className="flex items-center gap-1.5 text-muted-foreground text-xs">
										<span className="block size-5">
											<DailyCoin plain />
										</span>
										{resume ? "Coin already spent" : "1 coin"}
									</span>
								)}
							</div>
						)}
					</div>
				</div>
			</article>
		</li>
	);
}

/** The three games. A card opens the game; the coin goes in on the stage. */
export function GameHub({
	games,
	coins,
	claimedToday,
	signedIn,
	openPlay,
	onOpen,
}: {
	games: GameToday[];
	coins: number;
	claimedToday: boolean;
	signedIn: boolean;
	/** A play that is still running. */
	openPlay: PlayView | null;
	onOpen: (game: GameId) => void;
}) {
	const blockOf = (game: GameId): HubBlock => {
		if (!signedIn) {
			return "signed-out";
		}
		if (openPlay && openPlay.game !== game) {
			return "other-game-open";
		}
		if (coins > 0) {
			return null;
		}
		return claimedToday ? "no-coin" : "claim-first";
	};
	return (
		<section aria-labelledby="game-hub-title" className="space-y-3">
			<h2
				className="font-display font-extrabold text-[22px] uppercase leading-none"
				id="game-hub-title"
			>
				The games
			</h2>
			<ul className="grid gap-4 sm:grid-cols-3">
				{games.map((game) => (
					<GameCard
						block={blockOf(game.id)}
						game={game}
						key={game.id}
						onOpen={onOpen}
						resume={openPlay?.game === game.id}
					/>
				))}
			</ul>
		</section>
	);
}
