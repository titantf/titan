"use client";

/**
 * Titan Farm HUD, top of the screen: the farm's name plate with this week's
 * pay against the cap, the wallet (credits and level) and the water tank
 * (drips, the next drip's timer, when it is full). Display only: every
 * number comes in as a prop from the server's answers.
 */
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, LevelNum, Num } from "@/components/core/num";
import { formatNumberFull } from "@/lib/format";
import { DripArt, TowerArt } from "./farm-art-items";
import {
	cssVars,
	formatClock,
	formatSpan,
	spokenClock,
	useCountdown,
	useGain,
} from "./farm-scene-hooks";

/** The name plate: the page's heading, and the week's farm pay. */
export function FarmNamePlate({
	weekPaid,
	weekCap,
}: {
	weekPaid: number;
	weekCap: number;
}) {
	const share = weekCap > 0 ? Math.min(1, weekPaid / weekCap) : 0;
	return (
		<div className="tf-name">
			<h1 className="tf-name-title font-display font-extrabold uppercase">
				Titan Farm
			</h1>
			<div className="tf-name-week">
				<p className="tabular-nums">
					<span className="tf-hud-soft">Week pay </span>
					<CreditsIcon className="mr-0.5 size-3 align-middle" />
					<Credits cents={weekPaid} />
					<span className="tf-hud-soft">
						{" "}
						of <Credits cents={weekCap} />
					</span>
				</p>
				<span
					aria-hidden="true"
					className="tf-name-meter"
					style={cssVars({ "--share": share })}
				/>
			</div>
		</div>
	);
}

/** Credits and level. A rise in credits ticks up beside the purse. */
export function FarmWallet({
	credits,
	level,
}: {
	credits: number | null;
	level: number | null;
}) {
	const gained = useGain(credits);
	return (
		<div className="tf-wallet" data-wallet="">
			<CreditsIcon className="tf-wallet-icon" />
			<p className="tf-wallet-amount font-display font-extrabold tabular-nums">
				<span className="sr-only">Credits </span>
				{credits === null ? "-" : <Credits cents={credits} />}
			</p>
			{level === null ? null : (
				<p className="tf-wallet-level font-display font-extrabold tabular-nums">
					<span className="tf-hud-soft">LV</span> <LevelNum value={level} />
				</p>
			)}
			{gained.runs > 0 ? (
				<span
					aria-hidden="true"
					className="tf-float tf-float-credits font-display font-extrabold tabular-nums"
					key={gained.runs}
				>
					+<Credits cents={gained.gain} />
				</span>
			) : null}
		</div>
	);
}

/**
 * The water tank: a sight tube that fills to the regen line (`dripCap`);
 * bonus drips above it run the tube green. A new drip falls in with a plink.
 */
export function FarmTank({
	drips,
	dripCap,
	bonusCap,
	nextDripInSeconds,
	fullInSeconds,
}: {
	drips: number;
	dripCap: number;
	bonusCap: number;
	nextDripInSeconds: number | null;
	fullInSeconds: number | null;
}) {
	const next = useCountdown(nextDripInSeconds);
	const full = useCountdown(fullInSeconds);
	const gained = useGain(drips);
	const level = dripCap > 0 ? Math.min(1, Math.max(0, drips / dripCap)) : 0;
	const bonus = Math.max(0, drips - dripCap);
	const spoken = [
		`${formatNumberFull(drips)} of ${formatNumberFull(dripCap)} drips`,
		bonus > 0
			? `${formatNumberFull(bonus)} of them bonus, up to ${formatNumberFull(bonusCap)} in all`
			: "",
		next === null ? "the tank is full" : `next drip in ${spokenClock(next)}`,
	]
		.filter(Boolean)
		.join(", ");
	return (
		<div className="tf-tank" data-bonus={bonus > 0 ? "" : undefined}>
			<meter
				aria-label="Drips"
				aria-valuetext={spoken}
				className="sr-only"
				max={bonusCap}
				min={0}
				value={drips}
			/>
			<span aria-hidden="true" className="tf-tank-drop">
				<TowerArt className="size-full" />
				{gained.runs > 0 ? (
					<span className="tf-plink" key={gained.runs}>
						<DripArt className="size-full" />
					</span>
				) : null}
			</span>
			<div aria-hidden="true" className="tf-tank-read">
				<p className="font-display font-extrabold tabular-nums">
					<span className="tf-tank-count">
						<Num value={drips} />
					</span>
					<span className="tf-hud-soft">
						{" "}
						/ <Num value={dripCap} />
					</span>
					{bonus > 0 ? (
						<span className="tf-tank-bonus">
							{" "}
							+<Num value={bonus} /> bonus
						</span>
					) : null}
				</p>
				<span className="tf-tank-tube" style={cssVars({ "--level": level })}>
					<span className="tf-tank-water" />
				</span>
				<p className="tf-tank-next tabular-nums">
					{next === null ? "Tank full" : `Next drip ${formatClock(next)}`}
					{full !== null && full > 0 ? (
						<span className="tf-hud-soft"> · full in {formatSpan(full)}</span>
					) : null}
				</p>
			</div>
			{gained.runs > 0 ? (
				<span
					aria-hidden="true"
					className="tf-float tf-float-drips font-display font-extrabold tabular-nums"
					key={`gain-${gained.runs}`}
				>
					+<Num value={gained.gain} />
				</span>
			) : null}
		</div>
	);
}
