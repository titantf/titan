"use client";

import type { CrashSeat, CrashView } from "@hype/contracts/crash";
import {
	crashLimits,
	crashMultiplierAt,
	crashText,
} from "@hype/contracts/crash-rules";
import { Card, CardContent } from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { useMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";
import { formatNumber } from "@/lib/format";
import { playSfx } from "@/lib/sfx";
import { TableBar } from "../tables/slip-bar";
import { useTimeUp } from "../tables/use-round-clock";
import { BetForm, MyBet, SignInBar } from "./bet-bar";
import { Climb } from "./climb";
import { CrashMark } from "./crash-mark";
import { RoundPanel } from "./round-panel";
import { useCashOut, useFlight, useJustOpened, usePlaceBet } from "./use-crash";

/** What the last round gave the viewer. */
function MyResult({ seat }: { seat: CrashSeat }) {
	if (seat.status === "refunded") {
		return (
			<p className="text-center text-muted-foreground">
				Your last bet was given back.
			</p>
		);
	}
	if (seat.cashout === null) {
		return (
			<p className="text-center text-muted-foreground">
				You were still in when it crashed.
			</p>
		);
	}
	return (
		<p className="text-center font-medium text-success">
			You cashed out at {crashText(seat.cashout)} and got{" "}
			<CurrencyAmount amount={seat.payout} currency="luckycoins" />
		</p>
	);
}

/** Where the last rounds crashed. */
function LastCrashes({ rounds }: { rounds: CrashView["last"] }) {
	if (rounds.length === 0) {
		return null;
	}
	return (
		<ol
			aria-label="Last crash points, newest first"
			className="flex h-7 flex-wrap justify-center gap-1 overflow-hidden"
		>
			{rounds.map(({ crash, number }) => (
				<li key={number}>
					<CrashMark crash={crash} />
				</li>
			))}
		</ol>
	);
}

/** Tells how a round ended, never on the first view. */
function useTellResult(
	newest: CrashView["last"][number] | undefined,
	seat: CrashSeat | null
) {
	const told = useRef(newest?.number);
	const crash = newest?.crash;
	const number = newest?.number;
	const payout = seat?.payout ?? 0;
	useEffect(() => {
		if (crash === undefined || told.current === number) {
			return;
		}
		told.current = number;
		const won = payout > 0 ? ` You got ${payout} lucky coins.` : "";
		announce(`The round crashed at ${crashText(crash)}.${won}`);
		playSfx(payout > 0 ? "reveal" : "tick");
	}, [crash, number, payout]);
}

/** One table: the climb, the bet and the round. Mounted per table. */
export function CrashTableView({
	clockOffset,
	view,
}: {
	clockOffset: number;
	view: CrashView;
}) {
	const { last, mine, mineLast, round, table } = view;
	const me = useMe();
	const [newest] = last;
	const lastSeat = mineLast?.number === newest?.number ? mineLast : null;
	const flying = useTimeUp(round.startsAt, clockOffset);
	const ms = useFlight(round.startsAt, clockOffset, flying);
	const justOpened = useJustOpened(round.number);
	const place = usePlaceBet(() => playSfx("coin"));
	const cashOut = useCashOut((after) => {
		const out = after.mine ?? after.mineLast;
		if (out?.cashout) {
			announce(`You cashed out at ${crashText(out.cashout)}.`);
			playSfx("coin");
		}
	});
	useTellResult(newest, lastSeat);

	const { max, min } = crashLimits(table);
	const target = { round: round.number, table };
	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<div className="min-w-0 space-y-4">
				<Card>
					<CardContent className="space-y-4">
						<Climb
							clockOffset={clockOffset}
							flying={flying}
							ms={ms}
							view={view}
						/>
						<div className="min-h-5">
							{lastSeat && !flying ? <MyResult seat={lastSeat} /> : null}
						</div>
						<LastCrashes rounds={last} />
						<div className="flex items-center gap-2">
							<p className="min-w-0 flex-1 text-muted-foreground text-xs">
								Bet {formatNumber(min)} to {formatNumber(max)} once a round. The
								table keeps about 2.7% of all bets over time, like roulette. The
								server's clock decides when you got out.{" "}
								<Link
									className="underline underline-offset-2"
									href={"/docs/casino/crash" as Route}
								>
									How it works
								</Link>
							</p>
							<SfxToggle />
						</div>
					</CardContent>
				</Card>
				{me.data ? (
					<TableBar>
						{mine ? (
							<MyBet
								busy={cashOut.isPending}
								flying={flying}
								multiplier={crashMultiplierAt(ms)}
								onCashOut={() => cashOut.mutate(target)}
								seat={mine}
							/>
						) : (
							<BetForm
								balance={me.data.balances.luckycoins}
								busy={place.isPending}
								flying={flying}
								locked={flying || justOpened || place.isPending}
								onPlace={(bet) => place.mutate({ ...bet, ...target })}
								table={table}
							/>
						)}
					</TableBar>
				) : (
					<SignInBar />
				)}
			</div>
			<RoundPanel round={round} />
		</div>
	);
}
