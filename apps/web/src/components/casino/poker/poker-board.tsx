import type { PokerView } from "@hype/contracts/poker";
import { cn } from "@hype/ui/lib/utils";

import { CardDeck, CardPile, CardZone } from "../tables/card-table";
import { BOARD_ZONE } from "../tables/card-zones";
import { useSecondsLeft } from "../tables/use-round-clock";
import { Coins } from "./coins";
import { potsAt, type ShownTable, winnersOf } from "./table-state";
import { nameOf, statusWords, winnerWords } from "./words";

/** The five cards that won, or null while nobody has. */
export type WinningCards = ReadonlySet<string> | null;

/** The cards that did not win step back. */
export const winMark = (win: WinningCards) => (card: string) =>
	win && win.size > 0 && !win.has(card) ? "poker-dim" : undefined;

const BOARD = [0, 1, 2, 3, 4];

/** The cards everybody plays with, and the space for those to come. */
function BoardCards({ shown, win }: { shown: ShownTable; win: WinningCards }) {
	const { board } = shown;
	return (
		<div className="poker-board">
			<div className="flex justify-center gap-1">
				{board.length > 0 ? (
					<CardZone
						apart
						label="Cards on the table"
						markOf={winMark(win)}
						zone={BOARD_ZONE}
					/>
				) : (
					<span className="sr-only">No cards on the table yet</span>
				)}
				{BOARD.slice(board.length).map((at) => (
					<span aria-hidden="true" className="poker-slot" key={at} />
				))}
			</div>
		</div>
	);
}

/** Who won the hand that is over, how much and with what. */
function Winners({ shown }: { shown: ShownTable }) {
	if (!shown.ended) {
		return null;
	}
	return (
		<ul aria-label="Winners" className="poker-pill poker-winners titan-late">
			{winnersOf(shown.ended).map((winner) => (
				<li key={winner.seat.place}>
					<span className="font-semibold">{nameOf(winner.seat)}</span> wins{" "}
					<Coins amount={winner.payout} className="font-semibold" />
					<span className="block text-sm">{winnerWords(winner)}</span>
				</li>
			))}
		</ul>
	);
}

/** Everything in the pots; the main pot and the side pots when they differ. */
function Pots({ shown }: { shown: ShownTable }) {
	const { parts, total } = potsAt(shown.chairs, true);
	if (shown.ended || total === 0) {
		return null;
	}
	return (
		<div className="poker-pill">
			<p className="font-semibold">
				Pot <Coins amount={total} />
			</p>
			{parts.length > 0 ? (
				<ul className="flex flex-wrap justify-center gap-x-3 text-xs">
					{parts.map(({ coins, places }, at) => (
						<li key={places.join("-")}>
							{at === 0 ? "Main" : `Side ${at}`} <Coins amount={coins} />
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** Whose turn it is and how long it lasts, or what the table waits for. */
function StatusLine({
	clockOffset,
	status,
	view,
}: {
	clockOffset: number;
	status: string | undefined;
	view: PokerView;
}) {
	const left = useSecondsLeft(view.round.endsAt, clockOffset);
	const own = view.round.turn !== null && view.round.turn === view.mine;
	return (
		<p
			className={cn(
				"poker-pill truncate text-sm tabular-nums",
				own && "font-semibold text-base"
			)}
			suppressHydrationWarning
		>
			{status ?? statusWords(view, left)}
		</p>
	);
}

/** The middle of the table: the pots, the board and the clock. */
export function PokerBoard({
	clockOffset,
	shown,
	status,
	view,
	win,
}: {
	clockOffset: number;
	shown: ShownTable;
	/** Instead of the clock, at a table without one. */
	status?: string;
	view: PokerView;
	win: WinningCards;
}) {
	return (
		<div className="poker-rim">
			<div className="poker-felt">
				<div className="poker-head">
					<CardDeck />
					<Pots shown={shown} />
					<CardPile />
				</div>
				<BoardCards shown={shown} win={win} />
				<Winners shown={shown} />
				<StatusLine clockOffset={clockOffset} status={status} view={view} />
			</div>
		</div>
	);
}
