"use client";

import type {
	BlackjackOwnRound,
	BlackjackPastRound,
} from "@hype/contracts/blackjack";
import {
	BLACKJACK_TABLE_NAMES,
	BLACKJACK_TABLES,
	type BlackjackTable,
	handLabel,
	isBlackjackTable,
} from "@hype/contracts/blackjack-rules";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { RelativeTime } from "@/components/site/relative-time";
import { BLACKJACK_KEY } from "@/lib/live/query-keys";
import { CursorList, useCursorList } from "../cursor-list";
import { countLabel } from "../format";
import { SAMPLE_DATE, sampleHex } from "../samples";
import { HISTORY_ROW, TableHistory } from "../tables/history";
import { CardRow } from "../tables/titan-card";
import { handsWords, roundName } from "./words";

const LIMIT = 25;

/** Layout only (never shown): own rounds while the list loads. */
const SAMPLE_OWN: BlackjackOwnRound[] = Array.from({ length: 8 }, (_, n) => ({
	coins: 10,
	dealer: ["Th", "7c"],
	hands: [
		{
			cards: ["9s", "8d"],
			coins: 10,
			done: true,
			doubled: false,
			payout: 0,
			result: "lose",
		},
	],
	id: `sample-round-${n}`,
	insurance: null,
	insurancePayout: 0,
	number: 480 - n,
	payout: 0,
	settledAt: SAMPLE_DATE,
	status: "settled",
	table: "scrap",
}));

/** Layout only (never shown): rounds while the list loads. */
const SAMPLE_ROUNDS: BlackjackPastRound[] = Array.from(
	{ length: 8 },
	(_, n) => ({
		coins: 120,
		dealer: ["Th", "7c"],
		hash: sampleHex(64),
		number: 480 - n,
		payout: 72,
		players: 3,
		settledAt: SAMPLE_DATE,
		table: "scrap",
	})
);

/** How a round of the viewer ended. */
function OwnEnd({ round }: { round: BlackjackOwnRound }) {
	if (round.status === "open") {
		return <span>Still open</span>;
	}
	if (round.status === "refunded") {
		return <span>Given back</span>;
	}
	if (round.payout === 0) {
		return <span>No win</span>;
	}
	return (
		<span
			className={round.payout > round.coins ? "font-medium text-success" : ""}
		>
			Paid <CurrencyAmount amount={round.payout} currency="luckycoins" />
		</span>
	);
}

function OwnRow({ round }: { round: BlackjackOwnRound }) {
	const { dealer, hands } = round;
	const mine = hands.map((hand, at) => ({ cards: hand.cards, id: at }));
	return (
		<li className={HISTORY_ROW}>
			{mine.map(({ cards, id }) => (
				<CardRow cards={cards} key={id} label="Your cards" small />
			))}
			<span className="font-medium">
				{roundName(round.table, round.number)}
			</span>
			<span className="min-w-0 flex-1 basis-40 text-muted-foreground">
				{hands.length > 0 ? handsWords(hands) : null}
				{dealer.length > 0 ? `, dealer ${handLabel(dealer)}` : null}
			</span>
			<span className="text-muted-foreground">
				Bet <CurrencyAmount amount={round.coins} currency="luckycoins" />
			</span>
			<OwnEnd round={round} />
			{round.settledAt ? (
				<span className="text-muted-foreground text-xs">
					<RelativeTime date={round.settledAt} />
				</span>
			) : null}
		</li>
	);
}

function MyRounds() {
	const list = useCursorList<BlackjackOwnRound>({
		limit: LIMIT,
		path: "/api/casino/blackjack/mine",
		queryKey: [...BLACKJACK_KEY, "mine"],
	});
	return (
		<CursorList
			emptyDescription="Your hands show up here once you have played."
			emptyTitle="You have not played blackjack yet"
			errorTitle="Couldn't load your rounds"
			label="Loading your rounds"
			list={list}
			sample={SAMPLE_OWN}
		>
			{(rounds) => (
				<ul className="space-y-2">
					{rounds.map((round) => (
						<OwnRow key={round.id} round={round} />
					))}
				</ul>
			)}
		</CursorList>
	);
}

function RoundRow({ round }: { round: BlackjackPastRound }) {
	return (
		<li className={HISTORY_ROW}>
			<CardRow cards={round.dealer} label="Cards of the dealer" small />
			<span className="font-medium">
				{roundName(round.table, round.number)}
			</span>
			<span className="min-w-0 flex-1 basis-40 text-muted-foreground">
				Dealer {handLabel(round.dealer)},{" "}
				{countLabel(round.players, "player", "players")}
			</span>
			<span className="text-muted-foreground">
				Bets <CurrencyAmount amount={round.coins} currency="luckycoins" />
			</span>
			<span>
				Paid <CurrencyAmount amount={round.payout} currency="luckycoins" />
			</span>
			<span className="text-muted-foreground text-xs">
				<RelativeTime date={round.settledAt} />
			</span>
			<Link
				className="underline underline-offset-2"
				href={`/arcade/blackjack/fair?hash=${round.hash}`}
			>
				Check
			</Link>
		</li>
	);
}

function TableRounds({ table }: { table: BlackjackTable }) {
	const list = useCursorList<BlackjackPastRound>({
		limit: LIMIT,
		params: { table },
		path: "/api/casino/blackjack/history",
		queryKey: [...BLACKJACK_KEY, "history", table],
	});
	return (
		<CursorList
			emptyDescription="A round is listed here once it is over."
			emptyTitle="No rounds at this table yet"
			errorTitle="Couldn't load the rounds"
			label="Loading the rounds"
			list={list}
			sample={SAMPLE_ROUNDS}
		>
			{(rounds) => (
				<ul className="space-y-2">
					{rounds.map((round) => (
						<RoundRow key={round.number} round={round} />
					))}
				</ul>
			)}
		</CursorList>
	);
}

/** The viewer's rounds, or every round of a table (`?show=refined`). */
export function BlackjackHistory() {
	return (
		<TableHistory
			first="scrap"
			isTable={isBlackjackTable}
			names={BLACKJACK_TABLE_NAMES}
			tables={BLACKJACK_TABLES}
			yours={<MyRounds />}
			yoursLabel="Your rounds"
		>
			{(table) => <TableRounds table={table} />}
		</TableHistory>
	);
}
