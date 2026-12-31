"use client";

import {
	isSoloTable,
	SOLO_TABLE_NAMES,
	SOLO_TABLES,
	type SoloGame,
	type SoloTable,
	soloLimits,
} from "@hype/contracts/solo-rules";
import { Card, CardContent } from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { NumberTicker } from "@/components/beui/number-ticker";
import { CurrencyText } from "@/components/core/currency-amount";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { currencyWords } from "@/components/core/currency-words";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { QueryError } from "@/components/site/query-state";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { SignInBar } from "../crash/bet-bar";
import { TableBar } from "../tables/slip-bar";
import { TablePicker, useTableParam } from "../tables/table-picker";
import { LastRounds } from "./solo-mark";
import { endText, paidCoins, roundMark, type SoloRound } from "./solo-state";
import { type SoloView, useSoloView } from "./use-solo";

/** A game with its tables: loads what the player sees, or says why it can't. */
export function SoloFrame<Round extends SoloRound>({
	children,
	game,
	initial,
}: {
	children: (view: SoloView<Round>, table: SoloTable) => ReactNode;
	game: SoloGame;
	initial: SoloView<Round> | null;
}) {
	const [table, setTable] = useTableParam(isSoloTable, "scrap");
	const query = useSoloView(game, initial);
	return (
		<div className="space-y-4">
			<TablePicker
				isTable={isSoloTable}
				names={SOLO_TABLE_NAMES}
				onTable={setTable}
				players={[]}
				table={table}
				tables={SOLO_TABLES}
			/>
			{query.data ? children(query.data, table) : null}
			{!query.data && query.error ? (
				<QueryError
					error={query.error}
					onRetry={() => query.refetch()}
					title="Couldn't load the game"
				/>
			) : null}
			{query.data || query.error ? null : <Skeleton className="h-[30rem]" />}
		</div>
	);
}

/** The coins a round paid, rolling in as at the other tables. */
function Paid({ coins }: { coins: number }) {
	return (
		<>
			{" "}
			You got{" "}
			<span className="sr-only">{currencyWords("luckycoins", coins)}</span>
			<span aria-hidden="true" className="inline-flex items-center gap-1">
				<CurrencyIcon className="size-[1em] scale-110" currency="luckycoins" />
				<NumberTicker format={formatNumberFull} value={coins} />
			</span>
		</>
	);
}

/** How the round of this visit ended. */
function Ended({ round }: { round: SoloRound }) {
	const paid = paidCoins(round);
	return (
		<>
			<CurrencyText>{endText(round)}</CurrencyText>
			{paid === null ? null : <Paid coins={paid} />}
		</>
	);
}

/** The board with what it says under it, the bet bar and the round's hash. */
export function SoloLayout({
	bar,
	board,
	ended = null,
	game,
	last,
	panel,
	result,
	signedIn,
	table,
}: {
	/** What a player can do now; a visitor gets the way to sign in. */
	bar: ReactNode;
	board: ReactNode;
	/** The round of this visit that is over; its end stands for `result`. */
	ended?: SoloRound | null;
	game: SoloGame;
	last: readonly SoloRound[];
	panel: ReactNode;
	/** What to say while no round has ended. */
	result: string;
	signedIn: boolean;
	table: SoloTable;
}) {
	const { max, min } = soloLimits(game, table);
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<div className="min-w-0 space-y-4">
				<Card>
					<CardContent className="space-y-4">
						<div className="space-y-4" data-solo-board="">
							{board}
							<p
								className={
									ended && roundMark(ended).won
										? "min-h-6 text-balance text-center font-medium text-success"
										: "min-h-6 text-balance text-center text-muted-foreground"
								}
								role="status"
							>
								{ended ? (
									// Two rounds can end alike: a new one is still told.
									<Ended key={ended.number} round={ended} />
								) : (
									<CurrencyText>{result}</CurrencyText>
								)}
							</p>
						</div>
						<LastRounds game={game} rounds={last} />
						<div className="flex items-center gap-2">
							<p className="min-w-0 flex-1 text-muted-foreground text-xs">
								Bet {formatNumber(min)} to {formatNumber(max)} a round. The
								table keeps about 2.7% of all bets over time, like roulette.{" "}
								<Link
									className="underline underline-offset-2"
									href={`/docs/casino/${game}` as Route}
								>
									How it works
								</Link>
							</p>
							<SfxToggle />
						</div>
					</CardContent>
				</Card>
				{signedIn ? <TableBar>{bar}</TableBar> : <SignInBar />}
			</div>
			{panel}
		</div>
	);
}
