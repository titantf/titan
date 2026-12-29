import type { Route } from "next";
import type { ReactNode } from "react";

import { IntentLink } from "@/components/site/intent-link";

import { Sparkline } from "../exchange/sparkline";
import "@/pocket-wallet.css";

/** Lit segments of the meter: today's balance against the 30 day high. */
const SEGMENTS = 28;

const TONES = { "-1": "down", "0": "flat", "1": "up" } as const;

export interface CardAction {
	href: Route;
	label: string;
}

export interface CardFigures {
	/** "$976.4K": the short figure (the site's number rule). */
	balance: string;
	/** "$976,402.10": the exact figure, in the title and for screen readers. */
	balanceFull: string;
	/** "+$1.2K", "−300" or "0". */
	change: string;
	changeSign: -1 | 0 | 1;
	days: number;
	high: string;
	/** Today's balance as a share of the high, 0 to 1. */
	ratio: number;
	series: number[];
}

/** One of the three figures under the meter. */
export interface CardStat {
	/** "pw-spark" for a sparkline cell. */
	className?: string;
	label: string;
	/** Hover text, such as the exact figure. */
	title?: string;
	tone?: "down" | "flat" | "up";
	value: ReactNode;
}

/** The segmented meter: `ratio` 0 to 1, with words for screen readers. */
export interface CardMeter {
	label: string;
	ratio: number;
	text: string;
}

/** A small line chart in a stat cell, or a flat line without history. */
export function SparkStat({ series }: { series: readonly number[] }) {
	return series.length > 1 ? (
		<Sparkline
			className="h-full text-white [&_polygon]:fill-white/15"
			series={[...series]}
		/>
	) : (
		<span aria-hidden="true" className="pw-flat" />
	);
}

/**
 * The face of any wallet card under its head strip: a big figure, the meter,
 * three stats and the card's links. White ink on the card's colour; the links
 * close a popover around the wallet (`onNavigate`).
 */
export function CardFace({
	actions,
	amount,
	amountFull,
	meter,
	note,
	onNavigate,
	stats,
}: {
	actions: readonly CardAction[];
	amount: ReactNode;
	/** The exact figure, in the title and for screen readers. */
	amountFull: string;
	meter: CardMeter;
	note?: ReactNode;
	onNavigate?: () => void;
	stats: readonly CardStat[];
}) {
	const ratio = Math.min(1, Math.max(0, meter.ratio));
	const lit = Math.round(ratio * SEGMENTS);
	const percent = Math.round(ratio * 100);
	return (
		<>
			<p className="pw-amount" title={amountFull}>
				<span aria-hidden="true">{amount}</span>
				<span className="sr-only">{amountFull}</span>
			</p>
			{/* biome-ignore lint/a11y/useSemanticElements: <meter> cannot draw the card's segments */}
			<div
				aria-label={meter.label}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={percent}
				aria-valuetext={meter.text}
				className="pw-meter"
				role="meter"
			>
				{Array.from({ length: SEGMENTS }, (_, i) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: fixed segments, the position is the identity
					<span data-on={i < lit ? "" : undefined} key={i} />
				))}
			</div>
			<dl className="pw-stats">
				{stats.map((stat) => (
					<div key={stat.label}>
						<dt>{stat.label}</dt>
						<dd
							className={stat.className}
							data-tone={stat.tone}
							title={stat.title}
						>
							{stat.value}
						</dd>
					</div>
				))}
			</dl>
			<div className="pw-foot">
				{note ? <p className="pw-note">{note}</p> : <span />}
				<nav aria-label="Card links" className="pw-actions">
					{actions.map((action) => (
						<IntentLink
							className="pw-action"
							data-nodrag=""
							data-tap=""
							href={action.href}
							key={action.label}
							onClick={onNavigate}
						>
							{action.label}
						</IntentLink>
					))}
				</nav>
			</div>
		</>
	);
}

/**
 * A currency card's face: the balance, its 24 hour change, the meter against
 * the period's high and the balance line over the period.
 */
export function WalletCardBody({
	actions,
	figures,
	note,
	onNavigate,
}: {
	actions: readonly CardAction[];
	figures: CardFigures;
	note?: string;
	onNavigate?: () => void;
}) {
	const { days, ratio } = figures;
	const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100);
	return (
		<CardFace
			actions={actions}
			amount={figures.balance}
			amountFull={figures.balanceFull}
			meter={{
				label: `Balance against the ${days} day high`,
				ratio,
				text: `${percent}% of the ${days} day high`,
			}}
			note={note}
			onNavigate={onNavigate}
			stats={[
				{
					label: "24h",
					tone: TONES[figures.changeSign],
					value: figures.change,
				},
				{ label: `${days}d high`, value: figures.high },
				{
					className: "pw-spark",
					label: `${days} days`,
					value: <SparkStat series={figures.series} />,
				},
			]}
		/>
	);
}
