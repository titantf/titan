"use client";

import type { PokerSeat, PokerView } from "@hype/contracts/poker";
import type { PokerOptions } from "@hype/contracts/poker-rules";

import { useMe } from "@/hooks/use-me";
import { playSfx } from "@/lib/sfx";
import { SlipRow, TableBar } from "../tables/slip-bar";
import { CardRow } from "../tables/titan-card";
import { BuyInPanel } from "./buy-in-panel";
import { chairId } from "./poker-seat";
import { SeatButtons } from "./seat-buttons";
import { isLive, ownOptions, seatAt } from "./table-state";
import { TurnButtons } from "./turn-buttons";
import { useMakeMove, useSitDown } from "./use-poker";
import { visitorWords, worthOf } from "./words";

const none = () => undefined;

/** The viewer's cards again, where the thumb is; the table has them for all. */
export function HandLine({
	board,
	cards,
}: {
	board: readonly string[];
	cards: readonly string[];
}) {
	return (
		<div
			aria-hidden="true"
			className="flex items-center gap-2 px-1.5 text-sm md:hidden"
		>
			<CardRow apart cards={cards} label="Your cards" small />
			<span className="font-medium">{worthOf(cards, board)}</span>
		</div>
	);
}

/** The viewer's turn, played on the server. Mounted anew for each turn. */
function LiveTurn({
	clockOffset,
	options,
	seat,
	view,
}: {
	clockOffset: number;
	options: PokerOptions;
	seat: PokerSeat;
	view: PokerView;
}) {
	const move = useMakeMove();
	const { round, table } = view;
	const { number, step } = round;
	return (
		<TurnButtons
			clockOffset={clockOffset}
			onMove={(next, to) =>
				move.mutate({ move: next, round: number, step, table, to })
			}
			options={options}
			seat={seat}
			sent={move.isPending ? move.variables?.move : undefined}
			view={view}
		/>
	);
}

/** For a viewer without a chair: pick one, then bring coins. */
function VisitorBar({
	balance,
	lost,
	onPick,
	picked,
	signedIn,
	view,
}: {
	balance: number | null;
	lost: boolean;
	onPick: (place: number | null) => void;
	picked: number | null;
	signedIn: boolean;
	view: PokerView;
}) {
	const { round, table } = view;
	const sit = useSitDown(() => {
		onPick(null);
		playSfx("coin");
	});
	if (signedIn && picked !== null && !seatAt(round.seats, picked)) {
		return (
			<BuyInPanel
				balance={balance}
				busy={sit.isPending}
				error={sit.variables?.place === picked ? sit.error : null}
				key={picked}
				onCancel={() => {
					sit.reset();
					onPick(null);
					document.getElementById(chairId(picked))?.focus();
				}}
				onSend={(coins) => sit.mutate({ coins, place: picked, table })}
				sendLabel="Sit down with"
				table={table}
				title={`Chair ${picked + 1}`}
			/>
		);
	}
	return (
		<SlipRow
			busy={false}
			filled={false}
			locked
			onClear={none}
			onPlace={none}
			onRepeat={null}
			onUndo={none}
			placeLabel=""
			signedIn={signedIn}
		>
			{visitorWords(view, { lost, picked, signedIn })}
		</SlipRow>
	);
}

/** What the viewer can do now: sit down, play, or wait for the others. */
export function ActionBar({
	cards,
	clockOffset,
	lost,
	onLeave,
	onPick,
	picked,
	view,
}: {
	/** The viewer's two cards, or empty. */
	cards: readonly string[];
	clockOffset: number;
	/** The table gave the viewer's chair away. */
	lost: boolean;
	onLeave: () => void;
	onPick: (place: number | null) => void;
	/** The chair the viewer wants, or null. */
	picked: number | null;
	view: PokerView;
}) {
	const me = useMe();
	const { mine, round } = view;
	const balance = me.data?.balances.luckycoins ?? null;
	const seat = seatAt(round.seats, mine);
	if (!seat) {
		return (
			<TableBar still={picked === null}>
				<VisitorBar
					balance={balance}
					lost={lost}
					onPick={onPick}
					picked={picked}
					signedIn={Boolean(me.data)}
					view={view}
				/>
			</TableBar>
		);
	}
	const options = ownOptions(view);
	const plays = round.playing && isLive(seat);
	return (
		<TableBar>
			{plays && cards.length > 0 ? (
				<HandLine board={round.board} cards={cards} />
			) : null}
			{options ? (
				<LiveTurn
					clockOffset={clockOffset}
					key={`${round.number}-${round.step}`}
					options={options}
					seat={seat}
					view={view}
				/>
			) : (
				<SeatButtons
					balance={balance}
					onLeave={onLeave}
					seat={seat}
					view={view}
				/>
			)}
		</TableBar>
	);
}
