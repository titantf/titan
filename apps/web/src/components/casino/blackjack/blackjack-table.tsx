"use client";

import type { BlackjackSeat, BlackjackView } from "@hype/contracts/blackjack";
import {
	BLACKJACK_LIMITS,
	BLACKJACK_SEATS,
} from "@hype/contracts/blackjack-rules";
import { Card, CardContent } from "@hype/ui/components/card";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { CardDealer } from "@/components/beui/card-dealer";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { formatNumber } from "@/lib/format";
import { CardDeck, CardPile, CardZone } from "../tables/card-table";
import { blackjackCards, DEALER_ZONE } from "../tables/card-zones";
import { TableRoundPanel } from "../tables/round-panel";
import { useSecondsLeft } from "../tables/use-round-clock";
import { ActionBar } from "./action-bar";
import { Seat } from "./seat";
import { askedOf, type ShownRound, shownRound } from "./table-state";
import { useHeldRound, useTableNews } from "./use-blackjack";
import { dealerWords, statusWords } from "./words";

function Dealer({ shown }: { shown: ShownRound }) {
	const { dealer, over } = shown;
	const words = dealerWords(dealer);
	return (
		<div className="flex min-h-32 min-w-0 flex-col items-center gap-2 text-center">
			<h2 className="font-medium">
				Dealer
				{words ? (
					<span className={cn("text-muted-foreground", over && "titan-late")}>
						{" "}
						{words}
					</span>
				) : null}
			</h2>
			{dealer.length > 0 ? (
				<CardZone
					className="max-w-full"
					label="Cards of the dealer"
					zone={DEALER_ZONE}
				/>
			) : (
				<p className="my-auto max-w-72 text-muted-foreground text-sm">
					{shown.seats.length > 0
						? "Everybody gets two cards when the betting ends."
						: "Make a bet and the dealer deals. One player is enough."}
				</p>
			)}
		</div>
	);
}

/** Whose turn it is and how long it lasts. */
function StatusLine({
	clockOffset,
	shown,
	view,
}: {
	clockOffset: number;
	shown: ShownRound;
	view: BlackjackView;
}) {
	const left = useSecondsLeft(view.round.endsAt, clockOffset);
	const asked = askedOf(view);
	const loud = asked === "move" || asked === "insurance";
	return (
		<p
			className={cn(
				"text-center tabular-nums",
				loud ? "font-medium text-base" : "text-muted-foreground"
			)}
			suppressHydrationWarning
		>
			{shown.over ? `Round ${shown.number} is over. ` : null}
			{statusWords(view, left)}
		</p>
	);
}

/** What the round that is over gave the viewer. */
function OwnResult({ seat }: { seat: BlackjackSeat }) {
	const { coins, payout } = seat;
	if (payout === 0) {
		return (
			<p className="titan-late text-center text-muted-foreground">
				No win this round.
			</p>
		);
	}
	const amount = <CurrencyAmount amount={payout} currency="luckycoins" />;
	return payout > coins ? (
		<p className="titan-late text-center font-medium text-success">
			Your cards paid {amount}
		</p>
	) : (
		<p className="titan-late text-center">You got {amount} back</p>
	);
}

/** One table: the dealer, the players and what to do now. Mounted per table. */
export function BlackjackTableView({
	clockOffset,
	view,
}: {
	clockOffset: number;
	view: BlackjackView;
}) {
	const { round, table } = view;
	const held = useHeldRound(view.last?.number ?? 0);
	useTableNews(view);
	const shown = shownRound(view, held);
	const { mine, number, over, seats, turn } = shown;
	const own = mine === null ? undefined : seats[mine];
	const others = seats.filter((seat) => seat !== own);
	const handOf = (seat: BlackjackSeat) =>
		turn?.position === seat.position ? turn.hand : null;
	const { max, min } = BLACKJACK_LIMITS[table];
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<div className="min-w-0 space-y-4">
				<Card>
					<CardContent className="space-y-4">
						<div className="flex items-start justify-between gap-2">
							<p className="min-w-0 text-muted-foreground text-xs">
								Bet {formatNumber(min)} to {formatNumber(max)} a round. The
								dealer stands on 17, blackjack pays 3 to 2.{" "}
								<Link
									className="underline underline-offset-2"
									href={"/docs/casino/blackjack" as Route}
								>
									How to play
								</Link>
							</p>
							<SfxToggle />
						</div>
						<CardDealer cards={blackjackCards(shown)} className="space-y-4">
							<div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
								<CardDeck />
								<Dealer shown={shown} />
								<CardPile />
							</div>
							<StatusLine clockOffset={clockOffset} shown={shown} view={view} />
							{own ? (
								<div className="space-y-2">
									<Seat
										key={`${number}-${own.position}`}
										over={over}
										own
										seat={own}
										turn={handOf(own)}
									/>
									{over ? <OwnResult seat={own} /> : null}
								</div>
							) : null}
							{others.length > 0 ? (
								<ul
									aria-label="Players at the table"
									className="@container/seats grid grid-cols-2 gap-x-3 gap-y-4 rounded-xl bg-tint p-3 md:grid-cols-3"
								>
									{others.map((seat) => (
										<li className="min-w-0" key={`${number}-${seat.position}`}>
											<Seat
												over={over}
												own={false}
												seat={seat}
												turn={handOf(seat)}
											/>
										</li>
									))}
								</ul>
							) : null}
						</CardDealer>
					</CardContent>
				</Card>
				<ActionBar clockOffset={clockOffset} view={view} />
			</div>
			<TableRoundPanel
				fairPath="/arcade/blackjack/fair"
				hashLabel="Hash of the deck"
				note="The deck is shuffled before the first bet. After the round you can"
				round={{
					coins: round.seats.reduce((sum, { coins }) => sum + coins, 0),
					hash: round.hash,
					number: round.number,
					publicSeed: round.publicSeed,
				}}
			>
				<p className="text-muted-foreground">
					{round.seats.length === 0
						? "No bets in this round yet."
						: `${round.seats.length} of ${BLACKJACK_SEATS} seats taken.`}
				</p>
			</TableRoundPanel>
		</div>
	);
}
