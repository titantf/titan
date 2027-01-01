"use client";

import type { RouletteSeat, RouletteView } from "@hype/contracts/roulette";
import {
	mergeRouletteBets,
	ROULETTE_LIMITS,
	type RouletteStake,
	rouletteTotal,
} from "@hype/contracts/roulette-rules";
import { Card, CardContent } from "@hype/ui/components/card";
import { Toggle } from "@hype/ui/components/toggle";
import { AnimatePresence, motion } from "motion/react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { EASE_OUT, SPRING_LAYOUT } from "@/components/beui/ease";
import { EXIT } from "@/components/beui/game-parts";
import { NumberTicker } from "@/components/beui/number-ticker";
import { CurrencyIcon } from "@/components/core/currency-icon";
import { currencyWords } from "@/components/core/currency-words";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { useMe } from "@/hooks/use-me";
import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";
import { announce } from "@/lib/a11y";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { playSfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";
import { unansweredBet } from "../tables/repeat-bet";
import { useSecondsLeft, useTimeUp } from "../tables/use-round-clock";
import { pocketWords, ROULETTE_CHIPS, slipError } from "./board";
import { Pocket } from "./pocket";
import { RouletteBoard } from "./roulette-board";
import { RouletteWheel } from "./roulette-wheel";
import { RoundPanel } from "./round-panel";
import { SlipBar } from "./slip-bar";
import { useLanded, usePlaceBets } from "./use-roulette";

const LIMIT_TOAST = "roulette-limit";

/** Counts down to the spin; the first bet of a round starts it. */
function SpinClock({
	clockOffset,
	spinAt,
}: {
	clockOffset: number;
	spinAt: string | null;
}) {
	const left = useSecondsLeft(spinAt, clockOffset);
	if (left === null) {
		return "The first bet starts the clock";
	}
	return left > 0 ? `Spins in ${left} s` : "No more bets";
}

/** What the last round gave the viewer; the coins roll in. */
function MyResult({ seat }: { seat: RouletteSeat }) {
	if (seat.payout === 0) {
		return (
			<p className="text-center text-muted-foreground">
				No win on your last bets.
			</p>
		);
	}
	return (
		<p className="text-center font-medium text-success">
			Your bets paid{" "}
			<span className="sr-only">
				{currencyWords("luckycoins", seat.payout)}
			</span>
			<span aria-hidden="true" className="inline-flex items-center gap-1">
				<CurrencyIcon className="size-[1em] scale-110" currency="luckycoins" />
				<NumberTicker format={formatNumberFull} value={seat.payout} />
			</span>
		</p>
	);
}

/** The numbers the ball landed on lately, a new one sliding in on the left. */
function LastNumbers({ rounds }: { rounds: RouletteView["last"] }) {
	const reduce = usePrefersReducedMotion();
	if (rounds.length === 0) {
		return null;
	}
	return (
		<ol
			aria-label="Last numbers, newest first"
			className="mask-r-from-85% flex h-7 gap-1 overflow-hidden"
		>
			<AnimatePresence initial={false} mode="popLayout">
				{rounds.map(({ number, pocket }) => (
					<motion.li
						animate={{ opacity: 1, scale: 1, x: 0 }}
						className="shrink-0"
						exit={{ opacity: 0, transition: EXIT }}
						initial={
							reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, x: -8 }
						}
						key={number}
						layout={!reduce}
						transition={reduce ? { duration: 0 } : SPRING_LAYOUT}
					>
						<Pocket pocket={pocket} />
					</motion.li>
				))}
			</AnimatePresence>
		</ol>
	);
}

/** Tells the result once the wheel has stopped, never on the first view. */
function useTellResult(
	landed: number,
	pocket: number | null,
	seat: RouletteSeat | null
) {
	const told = useRef(landed);
	const payout = seat?.payout ?? 0;
	useEffect(() => {
		if (told.current === landed || pocket === null) {
			return;
		}
		told.current = landed;
		const won = payout > 0 ? ` Your bets paid ${payout} lucky coins.` : "";
		announce(`The ball landed on ${pocketWords(pocket)}.${won}`);
		playSfx(payout > 0 ? "reveal" : "tick");
	}, [landed, payout, pocket]);
}

/** The viewer's bets in the round that ended last, if there were any. */
const seatInLast = ({ last, mineLast }: RouletteView): RouletteSeat | null =>
	mineLast?.number === last[0]?.number ? mineLast : null;

/** One table: its wheel, its board and the slip. Mounted per table. */
export function RouletteTableView({
	clockOffset,
	view,
}: {
	clockOffset: number;
	view: RouletteView;
}) {
	const { last, mine, mineLast, round, table } = view;
	const me = useMe();
	const reduce = usePrefersReducedMotion();
	const [newest] = last;
	const newestNumber = newest?.number ?? 0;
	const landed = useLanded(newestNumber);
	const turning = newestNumber !== landed;
	const shown = last.filter(({ number }) => number <= landed);
	const pocket = shown[0]?.pocket ?? null;
	const lastSeat = seatInLast(view);
	const closed = useTimeUp(round.spinAt, clockOffset);

	const [between, setBetween] = useState(false);
	const [chip, setChip] = useState(ROULETTE_CHIPS[table][1] ?? 1);
	// What each tap added, so Undo takes back one tap.
	const [taps, setTaps] = useState<(readonly RouletteStake[])[]>([]);
	const slip = mergeRouletteBets(taps.flat());
	const place = usePlaceBets(() => {
		setTaps([]);
		playSfx("coin");
	});
	useTellResult(landed, pocket, lastSeat);

	const locked = turning || closed || place.isPending;
	const unanswered = unansweredBet(place, round.number);
	const placed = mine?.bets ?? [];
	// The chips stay on the board until the wheel has stopped.
	const onBoard = turning ? (lastSeat?.bets ?? []) : placed;
	const balance = me.data?.balances.luckycoins ?? null;
	const { max, min, round: roundMax } = ROULETTE_LIMITS[table];
	const perSpot = `${formatNumber(min)} to ${formatNumber(max)} on a spot`;
	const limits = `${perSpot}, at most ${formatNumber(roundMax)} a round.`;

	const add = (stakes: readonly RouletteStake[]) => {
		const error = slipError({ add: stakes, balance, placed, slip, table });
		if (error) {
			toast.error(error, { id: LIMIT_TOAST });
			return;
		}
		playSfx("tick");
		setTaps((before) => [...before, stakes]);
	};
	const repeat = mineLast?.bets.map(({ coins, spot }) => ({ coins, spot }));

	return (
		<div className="grid grid-cols-1 gap-4 lg:grid-cols-[20rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
			<Card>
				<CardContent className="space-y-4">
					<RouletteWheel
						pocket={newest?.pocket ?? null}
						round={newestNumber}
						turning={turning}
					>
						<AnimatePresence initial={false}>
							{pocket === null || turning ? null : (
								<motion.span
									animate={{ opacity: 1, scale: 1 }}
									className="inline-flex"
									initial={{ opacity: 0, scale: 0.7 }}
									key={landed}
									transition={{ duration: reduce ? 0 : 0.35, ease: EASE_OUT }}
								>
									<Pocket className="h-12 min-w-14 text-2xl" pocket={pocket} />
								</motion.span>
							)}
						</AnimatePresence>
						<p
							className="mt-1.5 max-w-28 text-muted-foreground text-xs"
							suppressHydrationWarning
						>
							{turning ? (
								"The wheel is turning"
							) : (
								<SpinClock clockOffset={clockOffset} spinAt={round.spinAt} />
							)}
						</p>
					</RouletteWheel>
					<div className="min-h-5">
						{lastSeat && !turning ? <MyResult seat={lastSeat} /> : null}
					</div>
					<LastNumbers rounds={shown} />
				</CardContent>
			</Card>
			<div className="min-w-0 space-y-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
				<Card>
					<CardContent className="space-y-3">
						<div className="flex flex-wrap items-center justify-end gap-2">
							<p className="min-w-0 basis-full text-muted-foreground text-xs sm:flex-1 sm:basis-0">
								{limits}{" "}
								<Link
									className="underline underline-offset-2"
									href={"/docs/casino/roulette" as Route}
								>
									What bets pay
								</Link>
							</p>
							<Toggle
								className="aria-pressed:bg-brand aria-pressed:text-brand-foreground"
								onPressedChange={setBetween}
								pressed={between}
								size="sm"
								variant="outline"
							>
								Between numbers
							</Toggle>
							<SfxToggle />
						</div>
						<RouletteBoard
							between={between}
							locked={locked || unanswered !== null}
							onBet={(spot) => add([{ coins: chip, spot }])}
							placed={onBoard}
							waiting={slip}
							won={turning ? null : pocket}
						/>
					</CardContent>
				</Card>
				<SlipBar
					busy={place.isPending}
					chip={chip}
					held={unanswered !== null}
					locked={locked}
					onChip={setChip}
					onClear={() => {
						place.reset();
						setTaps([]);
					}}
					onPlace={() =>
						place.mutate(
							unanswered ?? { bets: slip, round: round.number, table }
						)
					}
					onRepeat={
						repeat && placed.length === 0 && !turning ? () => add(repeat) : null
					}
					onUndo={() => setTaps((before) => before.slice(0, -1))}
					placed={rouletteTotal(placed)}
					signedIn={Boolean(me.data)}
					slip={slip}
					table={table}
				/>
			</div>
			<RoundPanel round={round} />
		</div>
	);
}
