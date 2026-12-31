"use client";

import {
	MINES_DEFAULT,
	MINES_MAX,
	MINES_MIN,
} from "@hype/contracts/mines-rules";
import type {
	MinesCashOutInput,
	MinesRevealInput,
	MinesRound,
	MinesView,
	PlaceMinesBetInput,
} from "@hype/contracts/solo";
import { type SoloTable, soloText } from "@hype/contracts/solo-rules";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type RefObject, useEffect, useRef, useState } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { toast } from "@/lib/toast";
import { useJustOpened } from "../crash/use-crash";
import { BetField, ChoiceRow, Fact, SoloBetForm, useStake } from "./bet-form";
import { showBoard } from "./show-board";
import { SoloFrame, SoloLayout } from "./solo-frame";
import { SoloRoundPanel } from "./solo-round-panel";
import {
	MINES_PICKS,
	minesStep,
	percentText,
	readMines,
	resultText,
} from "./solo-state";
import { hasRound, useSoloAction } from "./use-solo";

const MinesBoard = dynamic(
	() => import("./mines-board").then((m) => m.MinesBoard),
	{
		loading: () => (
			<Skeleton className="mx-auto aspect-square w-full max-w-md rounded-2xl" />
		),
		ssr: false,
	}
);

const NO_ROUND = { gems: [], hit: null, layout: null };

/** What the round pays now and with the next gem, and the way out of it. */
function OpenRound({
	busy,
	locked,
	onCashOut,
	opening,
	round,
}: {
	busy: boolean;
	locked: boolean;
	onCashOut: () => void;
	/** A tile waits for its answer: a cash-out now could come too late. */
	opening: boolean;
	round: MinesRound;
}) {
	const gems = round.gems.length;
	const { chance, next, now } = minesStep(round.coins, round.mines, gems);
	return (
		<div className="space-y-2">
			<p className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 px-1 text-muted-foreground text-sm">
				<Fact label="Next gem">
					{soloText(next.multiplier)},{" "}
					<CurrencyAmount amount={next.payout} currency="luckycoins" />
				</Fact>
				<Fact label="Chance">{percentText(chance)}</Fact>
			</p>
			<Button
				busy={busy}
				// An answer takes a blink: the button must not blink with it.
				className={cn(
					"h-14 w-full text-base",
					opening && "aria-disabled:opacity-100"
				)}
				disabled={locked || opening}
				onClick={(event) => {
					keepFocusNear(event);
					onCashOut();
				}}
				size="lg"
			>
				{gems === 0 ? "Take back" : "Cash out"}{" "}
				<CurrencyAmount amount={now.payout} currency="luckycoins" />
				{gems === 0 ? null : (
					<span className="opacity-80">{soloText(now.multiplier)}</span>
				)}
			</Button>
		</div>
	);
}

/** How many mines, how many coins, and the start. */
function StartForm({
	balance,
	busy,
	button,
	locked,
	minesText,
	onMines,
	onStart,
	stake,
	table,
}: {
	balance: number | null;
	busy: boolean;
	button: string;
	locked: boolean;
	minesText: string;
	onMines: (text: string) => void;
	onStart: (bet: { coins: number; mines: number }) => void;
	stake: ReturnType<typeof useStake>;
	table: SoloTable;
}) {
	const mines = readMines(minesText);
	const first = mines === null ? null : minesStep(0, mines, 0);
	return (
		<SoloBetForm
			balance={balance}
			busy={busy}
			button={button}
			choice={
				<ChoiceRow
					choices={MINES_PICKS.map((pick) => ({
						name: pick === 1 ? "1 mine" : `${pick} mines`,
						text: String(pick),
						value: String(pick),
					}))}
					label="Mines"
					onChoose={onMines}
					value={minesText.trim()}
				/>
			}
			facts={
				first ? (
					<>
						<Fact label="First gem">{soloText(first.next.multiplier)}</Fact>
						<Fact label="Chance">{percentText(first.chance)}</Fact>
					</>
				) : null
			}
			field={
				<BetField
					id="solo-mines"
					invalid={mines === null}
					label={`Mines, ${MINES_MIN} to ${MINES_MAX}`}
					mode="numeric"
					onText={onMines}
					text={minesText}
				/>
			}
			game="mines"
			locked={locked}
			onCoins={(coins) => {
				if (mines === null) {
					toast.error(`Choose ${MINES_MIN} to ${MINES_MAX} mines.`, {
						id: "solo-mines",
					});
				} else {
					onStart({ coins, mines });
				}
			}}
			stake={stake}
			table={table}
		/>
	);
}

/** A start with the keyboard goes on at the board, where the next step is. */
function goToBoard(board: RefObject<HTMLDivElement | null>) {
	if (document.activeElement?.matches("form :focus-visible")) {
		board.current?.querySelector<HTMLElement>("button[tabindex='0']")?.focus();
	}
}

/** What the page says while no round of this visit has ended. */
function wordsOf({ last, open }: MinesView): string {
	if (open) {
		const { now } = minesStep(open.coins, open.mines, open.gems.length);
		const found = open.gems.length === 1 ? "1 gem" : `${open.gems.length} gems`;
		return open.gems.length === 0
			? "Open a tile. Every gem raises what you can cash out."
			: `${found} found. You can cash out at ${soloText(now.multiplier)}.`;
	}
	const [before] = last;
	return before
		? `Last round: ${resultText(before)}`
		: "Find the gems and cash out before you hit a mine.";
}

function MinesTable({ table, view }: { table: SoloTable; view: MinesView }) {
	const { last, next, open } = view;
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const board = useRef<HTMLDivElement>(null);
	// Here and not in the form, which goes away during a round.
	const stake = useStake("mines", table);
	const [minesText, setMinesText] = useState(String(MINES_DEFAULT));
	/** The round of this visit: its board stays when it is over. */
	const [played, setPlayed] = useState(open?.number ?? null);
	const over = open ? undefined : last.find((one) => one.number === played);
	const round = open ?? over ?? NO_ROUND;
	const ended = over?.number;
	// The form is higher than the cash-out and would lie on the last tiles.
	useEffect(() => {
		if (ended !== undefined) {
			showBoard();
		}
	}, [ended]);

	const place = useSoloAction<PlaceMinesBetInput, MinesRound>({
		game: "mines",
		onDone: (_, bet) => {
			setPlayed(bet.round);
			goToBoard(board);
			invalidateMe();
		},
		path: "bets",
		wasDone: (after, bet) => hasRound(after, bet.round),
	});
	const reveal = useSoloAction<MinesRevealInput, MinesRound>({
		game: "mines",
		onDone: (after, pick) => {
			setPlayed(pick.round);
			if (!after.open) {
				invalidateMe();
			}
		},
		path: "reveal",
		wasDone: (after, pick) =>
			after.open?.number === pick.round
				? after.open.gems.includes(pick.tile)
				: hasRound(after, pick.round),
	});
	const cashOut = useSoloAction<MinesCashOutInput, MinesRound>({
		game: "mines",
		onDone: (_, out) => {
			setPlayed(out.round);
			invalidateMe();
		},
		path: "cash-out",
		wasDone: (after, out) => after.open?.number !== out.round,
	});

	// The two big buttons lie in the same place: a second tap must not end the
	// round that just started, or start one after the last gem.
	const justChanged = useJustOpened(open ? 1 : 0);
	const balance = me.data?.balances.luckycoins ?? null;
	return (
		<SoloLayout
			bar={
				open ? (
					<OpenRound
						busy={cashOut.isPending}
						locked={justChanged}
						onCashOut={() => cashOut.mutate({ round: open.number })}
						opening={reveal.isPending}
						round={open}
					/>
				) : (
					<StartForm
						balance={balance}
						busy={place.isPending}
						button={over ? "Play again" : "Start"}
						locked={justChanged || !next}
						minesText={minesText}
						onMines={setMinesText}
						onStart={(bet) => {
							if (next) {
								place.mutate({ ...bet, round: next.number, table });
							}
						}}
						stake={stake}
						table={table}
					/>
				)
			}
			board={
				<div ref={board}>
					<MinesBoard
						gems={round.gems}
						hit={round.hit}
						layout={round.layout}
						onPick={(tile) => {
							if (open) {
								reveal.mutate({ round: open.number, tile });
							}
						}}
						pending={reveal.isPending ? reveal.variables.tile : null}
						playable={Boolean(open) && !cashOut.isPending}
					/>
				</div>
			}
			ended={over}
			game="mines"
			last={last}
			panel={
				<SoloRoundPanel
					checkable={last[0]?.number ?? null}
					game="mines"
					open={Boolean(open)}
					round={open ?? next}
				/>
			}
			result={wordsOf(view)}
			signedIn={Boolean(me.data)}
			table={table}
		/>
	);
}

/** Mines (#6313): open tiles, and cash out before a mine. */
export const MinesGame = ({ initial }: { initial: MinesView | null }) => (
	<SoloFrame<MinesRound> game="mines" initial={initial}>
		{(view, table) => <MinesTable table={table} view={view} />}
	</SoloFrame>
);
