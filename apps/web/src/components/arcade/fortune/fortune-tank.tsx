"use client";

/**
 * The slot machine's spins tank. Display only: the counts and timers come in
 * as props from the server's answers.
 */
import "./fortune-tank.css";

import { fortuneSymbolSrc } from "./fortune-art";
import { FortunePic } from "./fortune-board";
import { clock, cssVars, spokenClock, useGain } from "./fortune-hooks";
import { ffExact, ffShort } from "./fortune-number";

/** The tank of spins: a sight tube to the timer's cap, bonus spins above it. */
export function SpinsTank({
	bonusCap,
	cap,
	count,
	fullInSeconds,
	nextInSeconds,
}: {
	bonusCap: number;
	cap: number;
	count: number;
	fullInSeconds: number | null;
	nextInSeconds: number | null;
}) {
	const level = cap > 0 ? Math.min(1, count / cap) : 0;
	const bonus = Math.max(0, count - cap);
	const gained = useGain(count);
	const spoken = [
		`${ffExact(count)} of ${ffExact(cap)} spins`,
		bonus > 0 ? `${ffExact(bonus)} of them bonus` : "",
		nextInSeconds === null
			? "the timer is full"
			: `next spin in ${spokenClock(nextInSeconds)}`,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<div className="ff-tank" data-bonus={bonus > 0 ? "" : undefined}>
			<meter
				aria-label="Spins"
				aria-valuetext={spoken}
				className="sr-only"
				max={Math.max(cap, bonusCap)}
				min={0}
				value={count}
			/>
			<span aria-hidden="true" className="ff-tank-icon">
				<FortunePic
					className="ff-tank-img"
					height={256}
					src={fortuneSymbolSrc("sandvich")}
					width={256}
				/>
			</span>
			<div
				aria-hidden="true"
				className="ff-tank-read"
				title={`${ffExact(count)} of ${ffExact(cap)} spins`}
			>
				<p className="font-display font-extrabold tabular-nums">
					<span className="ff-tank-count">{ffShort(count)}</span>
					<span className="ff-soft"> / {ffShort(cap)} spins</span>
					{bonus > 0 ? (
						<span className="ff-tank-bonus"> +{ffShort(bonus)} bonus</span>
					) : null}
				</p>
				<span className="ff-tube" style={cssVars({ "--level": level })}>
					<span />
				</span>
				<p className="ff-tank-next tabular-nums">
					{nextInSeconds === null
						? "Timer full"
						: `Next spin ${clock(nextInSeconds)}`}
					{fullInSeconds !== null && fullInSeconds > 0 ? (
						<span className="ff-soft">, full in {clock(fullInSeconds)}</span>
					) : null}
				</p>
			</div>
			{gained.runs > 0 ? (
				<span
					aria-hidden="true"
					className="ff-float ff-float-spins font-display font-extrabold tabular-nums"
					key={gained.runs}
				>
					+{ffShort(gained.gain)}
				</span>
			) : null}
		</div>
	);
}
