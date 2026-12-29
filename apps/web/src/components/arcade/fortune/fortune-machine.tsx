"use client";

/**
 * The Fort Fortune slot machine: a red cabinet with a cream marquee, three
 * reels of TF2 backpack icons, the bet chips, the big SPIN button and the
 * spins tank. Display only: the faces, the outcome and every count come in
 * as props from the server's answers.
 *
 * A spin runs in three beats. While the server answers, the reels roll.
 * When the answer is in, they stop left to right on the faces it rolled,
 * each with a small overshoot. A winning line then lights up, and only after
 * that does the machine report `onSettled`, so the page can show the new
 * numbers (and an attack or a raid) once the reels have had their say.
 * With reduced motion the reels do not roll: they dim, then fade to the new
 * faces one after another.
 */
import "./fortune-machine.css";

import type { FortuneOutcome } from "@hype/contracts/fortune";
import {
	FORTUNE_NAME,
	FORTUNE_SYMBOL_NAMES,
	FORTUNE_SYMBOLS,
	type FortuneReels,
	type FortuneSymbol,
} from "@hype/contracts/fortune-catalog";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";
import { TodoMark } from "@/components/site/section-count";
import { WinningsNote } from "../winnings-note";

import { fortuneSymbolSrc } from "./fortune-art";
import { FortunePic } from "./fortune-board";
import { DailyGoal, type FortuneGoalView } from "./fortune-goal";
import { clock, cssVars } from "./fortune-hooks";
import { ffCount, ffShort } from "./fortune-number";
import { playReelStop, playSpinWin, stopShuffle } from "./fortune-sounds";
import { SpinsTank } from "./fortune-tank";

/** A spin's answer, as the machine plays it. `key` is the server's spinId. */
export interface FortuneMachineResult {
	coins: number;
	key: string;
	note: string;
	outcome: FortuneOutcome;
	/** Reels (0 to 2) whose faces paid, from the server. */
	paylines: readonly number[];
	reels: FortuneReels;
}

const STOP_MS = 360;
const LAND_MS = 520;
const CALM_STOP_MS = 160;
const WIN_MS = 1500;

const around = (face: FortuneSymbol, step: number): FortuneSymbol => {
	const at = FORTUNE_SYMBOLS.indexOf(face);
	const n = FORTUNE_SYMBOLS.length;
	return FORTUNE_SYMBOLS[(((at + step) % n) + n) % n] ?? face;
};

/** The reels to light: the ones the server says paid. */
export const winningReels = (paylines: readonly number[]): boolean[] =>
	[0, 1, 2].map((i) => paylines.includes(i));

function Face({ face }: { face: FortuneSymbol }) {
	return (
		<span className="ff-face">
			<FortunePic eager height={256} src={fortuneSymbolSrc(face)} width={256} />
		</span>
	);
}

type ReelState = "idle" | "roll" | "land";

function Reel({
	face,
	index,
	state,
	win,
}: {
	face: FortuneSymbol;
	index: number;
	state: ReelState;
	win: boolean;
}) {
	let strip: FortuneSymbol[];
	if (state === "roll") {
		strip = [...FORTUNE_SYMBOLS, ...FORTUNE_SYMBOLS];
	} else if (state === "land") {
		// Five faces run in above the one it stops on, then that one lands.
		strip = [
			around(face, -1),
			face,
			around(face, 1),
			around(face, 3),
			around(face, 2),
			around(face, 5),
			around(face, 4),
		];
	} else {
		strip = [around(face, -1), face, around(face, 1)];
	}
	return (
		<span
			className="ff-reel"
			data-state={state}
			data-win={win ? "" : undefined}
			style={cssVars({ "--i": index })}
		>
			<span className="ff-strip" key={`${state}-${face}`}>
				{strip.map((symbol, i) => (
					// The strip repeats faces; their place is their identity.
					// biome-ignore lint/suspicious/noArrayIndexKey: see above
					<Face face={symbol} key={i} />
				))}
			</span>
		</span>
	);
}

function reelState(
	index: number,
	landed: number,
	rolling: boolean,
	reduced: boolean
): ReelState {
	if (reduced) {
		return "idle";
	}
	if (index < landed) {
		return "land";
	}
	return rolling ? "roll" : "idle";
}

function machineLine({
	locked,
	result,
	rolling,
	said,
	short,
	won,
}: {
	locked: string | null;
	said: string | null;
	result: FortuneMachineResult | null;
	rolling: boolean;
	short: boolean;
	won: boolean;
}): string {
	if (locked) {
		return locked;
	}
	if (said && !rolling) {
		return said;
	}
	if (won && result) {
		return result.note;
	}
	if (rolling) {
		return "Rolling";
	}
	if (result) {
		return result.note;
	}
	if (short) {
		return "Not enough spins for this bet.";
	}
	return "Three rockets attack, three knives raid.";
}

function BonusButton({
	busy,
	onCheckIn,
	pending,
	spins,
}: {
	busy: boolean;
	onCheckIn: () => void;
	pending: boolean;
	spins: number;
}) {
	return (
		<button
			aria-busy={pending}
			className="ff-bonus font-display font-extrabold uppercase"
			disabled={busy}
			onClick={onCheckIn}
			type="button"
		>
			{pending ? <Spinner className="mr-2 inline-block" /> : null}
			Daily bonus: +{spins} spins
			<TodoMark className="ml-2" kinds={["fortune-check-in"]} />
		</button>
	);
}

export function FortuneMachine({
	bet,
	bets,
	bonusCap,
	busy,
	checkIn,
	className,
	goal,
	locked,
	onBet,
	onCheckIn,
	onPays,
	onSettled,
	onSpin,
	reduced,
	reels,
	result,
	said,
	spinning,
	spins,
}: {
	bet: number;
	bets: readonly number[];
	bonusCap: number;
	/** Another action is on its way: nothing can be pressed. */
	busy: boolean;
	checkIn: {
		done: boolean;
		nextInSeconds: number;
		/** The daily bonus is on its way. */
		pending: boolean;
		spins: number;
	};
	className?: string;
	goal: FortuneGoalView;
	/** Why the machine cannot spin now (an attack or a raid waits), or null. */
	locked: string | null;
	onBet: (bet: number) => void;
	onCheckIn: () => void;
	onPays: () => void;
	onSettled: () => void;
	onSpin: () => void;
	reduced: boolean;
	/** The faces on show while no spin plays. */
	reels: FortuneReels;
	/** What the last build, repair or daily bonus did; shown until the next spin. */
	said: string | null;
	/** The last spin's answer; a new `key` plays it. */
	result: FortuneMachineResult | null;
	/** The spin request is on its way. */
	spinning: boolean;
	spins: {
		cap: number;
		count: number;
		fullInSeconds: number | null;
		nextInSeconds: number | null;
	};
}) {
	// How many reels have stopped on the answer, and whether its line shows.
	const [play, setPlay] = useState<{
		key: string;
		landed: number;
		win: boolean;
	} | null>(null);

	const settled = useRef(onSettled);
	useEffect(() => {
		settled.current = onSettled;
	});
	const resultKey = result?.key ?? null;
	// A new answer (its key) starts the play; the rest is read from it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (resultKey === null || !result) {
			return;
		}
		const step = reduced ? CALM_STOP_MS : STOP_MS;
		const land = reduced ? 300 : LAND_MS;
		const paid = result.outcome.kind !== "none";
		const timers = [0, 1, 2].map((i) =>
			window.setTimeout(() => {
				setPlay({ key: resultKey, landed: i + 1, win: false });
				playReelStop(i);
			}, i * step)
		);
		const lit = 2 * step + land;
		timers.push(
			window.setTimeout(() => {
				setPlay({ key: resultKey, landed: 3, win: paid });
				playSpinWin(result);
			}, lit),
			window.setTimeout(
				() => {
					setPlay(null);
					settled.current();
				},
				lit + (paid ? WIN_MS : 250)
			)
		);
		return () => {
			for (const id of timers) {
				window.clearTimeout(id);
			}
		};
	}, [resultKey]);
	// Leaving the page ends the roll, and its sound with it.
	useEffect(() => stopShuffle, []);

	const playing = play !== null && result !== null && play.key === result.key;
	const wins = playing && play.win ? winningReels(result.paylines) : null;
	const faces: FortuneReels = playing ? result.reels : reels;
	const landed = playing ? play.landed : 0;
	const won = playing && play.win;
	const rolling = spinning || playing;
	const stateOf = (i: number) => reelState(i, landed, rolling, reduced);
	const short = spins.count < bet;
	const canSpin = !(busy || rolling || locked || short);
	const line = machineLine({ locked, result, rolling, said, short, won });

	return (
		<section
			aria-label="Slot machine"
			className={cn("ff-machine", className)}
			data-calm={reduced ? "" : undefined}
			data-rolling={rolling ? "" : undefined}
		>
			<div aria-hidden="true" className="ff-marquee">
				<span className="ff-bulbs" />
				<span className="ff-marquee-text font-display font-extrabold uppercase">
					{FORTUNE_NAME}
				</span>
			</div>
			<div
				className="ff-window"
				data-dim={reduced && rolling && landed === 0 ? "" : undefined}
			>
				{faces.map((face, i) => (
					<Reel
						face={playing && i >= landed ? (reels[i] ?? face) : face}
						index={i}
						// Each reel's place in the row is its identity.
						// biome-ignore lint/suspicious/noArrayIndexKey: see above
						key={i}
						state={stateOf(i)}
						win={wins?.[i] ?? false}
					/>
				))}
				<span aria-hidden="true" className="ff-payline" />
			</div>
			<p
				aria-live="polite"
				className="ff-line"
				data-win={won ? "" : undefined}
				role="status"
			>
				<span className="sr-only">
					{playing && landed === 3
						? `${result.reels.map((face) => FORTUNE_SYMBOL_NAMES[face]).join(", ")}. `
						: ""}
				</span>
				{line}
				{won && result && result.coins > 0 ? (
					<span
						aria-hidden="true"
						className="ff-float ff-float-coins font-display font-extrabold tabular-nums"
					>
						+{ffShort(result.coins)}
					</span>
				) : null}
			</p>
			<div className="ff-controls">
				<fieldset className="ff-bets">
					<legend className="sr-only">Bet</legend>
					<span
						aria-hidden="true"
						className="ff-bets-label font-display font-extrabold uppercase"
					>
						Bet
					</span>
					{bets.map((value) => (
						<button
							aria-pressed={value === bet}
							className="ff-chip font-display font-extrabold tabular-nums"
							disabled={rolling || spins.count < value}
							key={value}
							onClick={() => onBet(value)}
							type="button"
						>
							<span className="sr-only">Bet </span>x{value}
						</button>
					))}
				</fieldset>
				<button
					className="ff-spin font-display font-extrabold uppercase"
					disabled={!canSpin}
					onClick={onSpin}
					type="button"
				>
					<span className="ff-spin-word">{rolling ? "Rolling" : "Spin"}</span>
					<span className="ff-spin-cost tabular-nums">
						{ffCount(bet, "spin")}
					</span>
				</button>
			</div>
			<SpinsTank
				bonusCap={bonusCap}
				cap={spins.cap}
				count={spins.count}
				fullInSeconds={spins.fullInSeconds}
				nextInSeconds={spins.nextInSeconds}
			/>
			<DailyGoal goal={goal} />
			<div className="ff-machine-foot">
				{checkIn.done ? (
					<p className="ff-soft tabular-nums">
						Daily bonus again in {clock(checkIn.nextInSeconds)}
					</p>
				) : (
					<BonusButton
						busy={busy}
						onCheckIn={onCheckIn}
						pending={checkIn.pending}
						spins={checkIn.spins}
					/>
				)}
				<button className="ff-link" onClick={onPays} type="button">
					What pays
				</button>
			</div>
			<WinningsNote className="ff-soft text-xs" />
		</section>
	);
}
