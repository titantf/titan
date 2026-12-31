"use client";

import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import { soloText } from "@hype/contracts/solo-rules";

import { ordinal } from "@/components/casino/format";
import { scoreText } from "@/components/casino/rhythm/words";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits, Num } from "@/components/core/num";

import { Count, type GameStatus, Unit, Until } from "./status-parts";

type Of<Game extends keyof ArcadeOverview> = NonNullable<ArcadeOverview[Game]>;

const Coins = ({ amount }: { amount: number }) => (
	<CurrencyAmount amount={amount} currency="luckycoins" />
);

export function bingoStatus(bingo: Of<"bingo">): GameStatus {
	return {
		big:
			bingo.phase === "draw" ? (
				"Draw is on"
			) : (
				<Until ended="Starting…" to={bingo.startsAt} />
			),
		line: (
			<>
				{bingo.phase === "sale" ? <span>until the next draw</span> : null}
				{bingo.cards > 0 ? (
					<Count n={bingo.cards} one="card in it" other="cards in it" />
				) : (
					<span>no cards in it yet</span>
				)}
				{bingo.pot > 0 ? (
					<span>
						prizes <Coins amount={bingo.pot} />
					</span>
				) : null}
				{bingo.mine ? (
					<Count n={bingo.mine} one="card is yours" other="cards are yours" />
				) : null}
			</>
		),
	};
}

export function coinflipsStatus({ best, open }: Of<"coinflips">): GameStatus {
	if (open === 0) {
		return { hint: "No open flips. Start one." };
	}
	return {
		big: (
			<>
				<Num value={open} />
				<Unit>{open === 1 ? "open flip to join" : "open flips to join"}</Unit>
			</>
		),
		line:
			best > 0 ? (
				<span>
					biggest stake <Coins amount={best} />
				</span>
			) : null,
	};
}

export function giveawaysStatus(giveaways: Of<"giveaways">): GameStatus {
	if (giveaways.active === 0) {
		return { hint: "No giveaways right now. Host one." };
	}
	return {
		big: <Credits cents={giveaways.pot} />,
		line: (
			<>
				<Count
					n={giveaways.active}
					one="active giveaway"
					other="active giveaways"
				/>
				{giveaways.nextEndsAt ? (
					<Until
						before="next one ends in"
						ended="one is ending now"
						to={giveaways.nextEndsAt}
					/>
				) : null}
			</>
		),
	};
}

export function jackpotStatus(jackpot: Of<"jackpot">): GameStatus {
	if (jackpot.players === 0) {
		return { hint: "The pot is empty. Put in the first coins." };
	}
	return {
		big: <Coins amount={jackpot.coins} />,
		line: (
			<>
				<Count n={jackpot.players} one="player in" other="players in" />
				{jackpot.drawAt ? (
					<Until before="draws in" ended="drawing now" to={jackpot.drawAt} />
				) : (
					<span>waiting for players</span>
				)}
				{jackpot.entered ? <span>you are in</span> : null}
			</>
		),
	};
}

export function lotteryStatus(lottery: Of<"lottery">): GameStatus {
	return {
		big: <Credits cents={lottery.pot} />,
		line: (
			<>
				<span>Lottery #{lottery.number}</span>
				<Count n={lottery.ticketCount} one="ticket" />
				<Until before="draws in" ended="drawing now" to={lottery.drawAt} />
				{lottery.mine ? (
					<Count
						n={lottery.mine}
						one="ticket is yours"
						other="tickets are yours"
					/>
				) : null}
			</>
		),
	};
}

export function safeStatus(safe: Of<"safe">): GameStatus {
	return {
		big: <Credits cents={safe.pot} />,
		line: (
			<>
				<span>The {ordinal(safe.number)} safe</span>
				<Count n={safe.attemptCount} one="attempt" />
			</>
		),
	};
}

export function rouletteStatus(roulette: Of<"roulette">): GameStatus {
	if (roulette.players === 0) {
		return { hint: "The board is empty. Place the first bet." };
	}
	return {
		big: (
			<>
				<Coins amount={roulette.coins} />
				<Unit>on the board</Unit>
			</>
		),
		line: (
			<>
				<Count n={roulette.players} one="player" />
				{roulette.spinsAt ? (
					<Until before="spins in" ended="spinning now" to={roulette.spinsAt} />
				) : null}
			</>
		),
	};
}

export function blackjackStatus(blackjack: Of<"blackjack">): GameStatus {
	if (blackjack.players === 0) {
		return { hint: "The tables are free. Take a seat." };
	}
	return {
		big: (
			<>
				<Coins amount={blackjack.coins} />
				<Unit>on the tables</Unit>
			</>
		),
		line: <Count n={blackjack.players} one="player" />,
	};
}

export function pokerStatus({ players }: Of<"poker">): GameStatus {
	return players === 0
		? { hint: "The tables are free. Take a seat." }
		: {
				big: (
					<>
						<Num value={players} />
						<Unit>
							{players === 1 ? "player at the tables" : "players at the tables"}
						</Unit>
					</>
				),
			};
}

export function crashStatus(crash: Of<"crash">): GameStatus {
	if (crash.players === 0) {
		return { hint: "No bets yet. Place the first one." };
	}
	return {
		big: (
			<>
				<Coins amount={crash.coins} />
				<Unit>on board</Unit>
			</>
		),
		line: (
			<>
				<Count n={crash.players} one="player" />
				{crash.startsAt ? (
					<Until
						before="takes off in"
						ended="taking off now"
						to={crash.startsAt}
					/>
				) : (
					<span>in the air now</span>
				)}
			</>
		),
	};
}

export function minesStatus({ mine }: Of<"mines">): GameStatus {
	return mine === null
		? { hint: "Find the gems, not the mines." }
		: {
				big: (
					<>
						<Coins amount={mine} />
						<Unit>in your open round</Unit>
					</>
				),
			};
}

/** The best of the last rounds, or what to do while there are none. */
const bestPay = (best: number | null, hint: string): GameStatus =>
	best === null
		? { hint }
		: {
				big: (
					<>
						{soloText(best)}
						<Unit>best of the last rounds</Unit>
					</>
				),
			};

export const plinkoStatus = ({ best }: Of<"plinko">): GameStatus =>
	bestPay(best, "Drop the first ball.");

export const slideStatus = ({ best }: Of<"slide">): GameStatus =>
	bestPay(best, "Pick a target and start the reel.");

export function rhythmStatus({ best, leader }: Of<"rhythm">): GameStatus {
	const top = leader?.you ? "you" : leader?.name;
	if (best) {
		return {
			big: (
				<>
					{scoreText(best)}
					<Unit>your best</Unit>
				</>
			),
			line: leader ? (
				<span>
					{top} {leader.you ? "lead" : "leads"} today with{" "}
					{scoreText(leader.score)}
				</span>
			) : (
				<span>nobody has a score today yet</span>
			),
		};
	}
	return leader
		? {
				big: (
					<>
						{scoreText(leader.score)}
						<Unit>to beat today</Unit>
					</>
				),
				line: <span>{top} leads today</span>,
			}
		: { hint: "No score today yet. Set the first one." };
}
