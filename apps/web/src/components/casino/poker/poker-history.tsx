"use client";

import type { PokerOwnHand, PokerPastHand } from "@hype/contracts/poker";
import {
	isPokerTable,
	POKER_TABLE_NAMES,
	POKER_TABLES,
	type PokerTable,
} from "@hype/contracts/poker-rules";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";
import { POKER_KEY } from "@/lib/live/query-keys";
import { CursorList, useCursorList } from "../cursor-list";
import { countLabel } from "../format";
import { SAMPLE_DATE, sampleHex } from "../samples";
import { HISTORY_ROW, TableHistory } from "../tables/history";
import { CardRow } from "../tables/titan-card";
import { POKER_API } from "./paths";
import { handName, worthOf } from "./words";

const LIMIT = 25;
const SAMPLE_BOARD = ["Th", "7c", "2s", "Kd", "4h"];

/** Layout only (never shown): own hands while the list loads. */
const SAMPLE_OWN: PokerOwnHand[] = Array.from({ length: 8 }, (_, n) => ({
	board: SAMPLE_BOARD,
	cards: ["9s", "8d"],
	coins: 10,
	folded: false,
	hash: sampleHex(64),
	id: `sample-hand-${n}`,
	number: 480 - n,
	payout: 0,
	settledAt: SAMPLE_DATE,
	status: "settled",
	table: "scrap",
}));

/** Layout only (never shown): hands while the list loads. */
const SAMPLE_HANDS: PokerPastHand[] = Array.from({ length: 8 }, (_, n) => ({
	board: SAMPLE_BOARD,
	coins: 120,
	hash: sampleHex(64),
	number: 480 - n,
	players: 3,
	settledAt: SAMPLE_DATE,
	table: "scrap",
}));

function Board({ cards }: { cards: readonly string[] }) {
	return cards.length > 0 ? (
		<CardRow apart cards={cards} label="Cards on the table" small />
	) : null;
}

function CheckLink({ hash }: { hash: string }) {
	return (
		<Link
			className="underline underline-offset-2"
			href={`/arcade/poker/fair?hash=${hash}`}
		>
			Check
		</Link>
	);
}

/** How a hand of the viewer ended. */
function OwnEnd({ hand }: { hand: PokerOwnHand }) {
	if (hand.status === "refunded") {
		return <span>Given back</span>;
	}
	if (hand.payout === 0) {
		return <span>{hand.folded ? "Folded" : "No win"}</span>;
	}
	return (
		<span
			className={hand.payout > hand.coins ? "font-medium text-success" : ""}
		>
			Won <CurrencyAmount amount={hand.payout} currency="luckycoins" />
		</span>
	);
}

function OwnRow({ hand }: { hand: PokerOwnHand }) {
	const { board, cards, folded } = hand;
	return (
		<li className={HISTORY_ROW}>
			<CardRow cards={cards} label="Your cards" small />
			<Board cards={board} />
			<span className="font-medium">{handName(hand.table, hand.number)}</span>
			<span className="min-w-0 flex-1 basis-32 text-muted-foreground">
				{folded ? null : worthOf(cards, board)}
			</span>
			<span className="text-muted-foreground">
				Put in <CurrencyAmount amount={hand.coins} currency="luckycoins" />
			</span>
			<OwnEnd hand={hand} />
			<span className="text-muted-foreground text-xs">
				<RelativeTime date={hand.settledAt} />
			</span>
			{hand.status === "settled" ? <CheckLink hash={hand.hash} /> : null}
		</li>
	);
}

function MyHands() {
	const list = useCursorList<PokerOwnHand>({
		limit: LIMIT,
		path: POKER_API.mine,
		queryKey: [...POKER_KEY, "mine"],
	});
	return (
		<CursorList
			emptyDescription="Your hands show up here once you have played."
			emptyTitle="You have not played poker yet"
			errorTitle="Couldn't load your hands"
			label="Loading your hands"
			list={list}
			sample={SAMPLE_OWN}
		>
			{(hands) => (
				<ul className="space-y-2">
					{hands.map((hand) => (
						<OwnRow hand={hand} key={hand.id} />
					))}
				</ul>
			)}
		</CursorList>
	);
}

function HandRow({ hand }: { hand: PokerPastHand }) {
	return (
		<li className={HISTORY_ROW}>
			<Board cards={hand.board} />
			<span className="font-medium">{handName(hand.table, hand.number)}</span>
			<span className="min-w-0 flex-1 basis-32 text-muted-foreground">
				{countLabel(hand.players, "player", "players")}
				{hand.board.length === 0 ? ", over before the flop" : null}
			</span>
			<span>
				Pot <CurrencyAmount amount={hand.coins} currency="luckycoins" />
			</span>
			<span className="text-muted-foreground text-xs">
				<RelativeTime date={hand.settledAt} />
			</span>
			<CheckLink hash={hand.hash} />
		</li>
	);
}

function TableHands({ table }: { table: PokerTable }) {
	const list = useCursorList<PokerPastHand>({
		limit: LIMIT,
		params: { table },
		path: POKER_API.history,
		queryKey: [...POKER_KEY, "history", table],
	});
	return (
		<CursorList
			emptyDescription="A hand is listed here once it is over."
			emptyTitle="No hands at this table yet"
			errorTitle="Couldn't load the hands"
			label="Loading the hands"
			list={list}
			sample={SAMPLE_HANDS}
		>
			{(hands) => (
				<ul className="space-y-2">
					{hands.map((hand) => (
						<HandRow hand={hand} key={hand.number} />
					))}
				</ul>
			)}
		</CursorList>
	);
}

/** The viewer's hands, or every hand of a table (`?show=refined`). */
export function PokerHistory() {
	return (
		<TableHistory
			first="scrap"
			isTable={isPokerTable}
			names={POKER_TABLE_NAMES}
			tables={POKER_TABLES}
			yours={<MyHands />}
			yoursLabel="Your hands"
		>
			{(table) => <TableHands table={table} />}
		</TableHistory>
	);
}
