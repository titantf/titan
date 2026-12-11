"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { formatCredits } from "@/lib/format";
import { playSfx } from "@/lib/sfx";

import { PlayerChip } from "./bits";
import { landingTurn, shadeAt, sliceTitle } from "./jackpot-lib";
import type { JackpotParticipant, JackpotResult } from "./types";

/** Length of the run-down (`pot-land` in arcade.css). */
const LAND_MS = 4600;
const R = 42;
const C = 2 * Math.PI * R;
/** Radius of the marker arc outside the viewer's slice. */
const MARK_R = 49.2;

function stillPage() {
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		document.documentElement.hasAttribute("data-quiet")
	);
}

/**
 * Pot distribution donut (legacy Chart.js pie). Slices grow and slide as
 * deposits change. `drawing`: the wheel turns while the pot is being drawn.
 * `landing`/`landed` with `turn`: it runs down and stops with the winner's
 * slice under the pointer (the draw card below).
 */
export function PotDonut({
	participants,
	sum,
	viewerId,
	drawing = false,
	className = "size-40",
	turn,
	phase,
	winnerId,
}: {
	participants: JackpotParticipant[];
	sum: number;
	viewerId: string | null;
	drawing?: boolean;
	className?: string;
	/** Degrees the wheel turns to its stop (landingTurn). */
	turn?: number;
	phase?: "landing" | "landed";
	winnerId?: string;
}) {
	let offset = 0;
	return (
		<svg
			aria-label="Pot distribution"
			className={cn("pot-donut", className)}
			data-drawing={drawing && !phase ? "" : undefined}
			data-landed={phase === "landed" ? "" : undefined}
			data-landing={phase === "landing" ? "" : undefined}
			role="img"
			style={
				turn === undefined
					? undefined
					: ({ "--to": `${turn}deg` } as CSSProperties)
			}
			viewBox="0 0 100 100"
		>
			<circle
				cx="50"
				cy="50"
				fill="none"
				r={R}
				stroke="var(--color-muted)"
				strokeWidth="12"
			/>
			<g className="pot-wheel">
				{sum > 0
					? participants.map((p, i) => {
							const len = (p.deposit / sum) * C;
							const mine = viewerId !== null && p.player?.userId === viewerId;
							const el = (
								<g key={p.player?.userId ?? i}>
									<circle
										className="pot-slice"
										cx="50"
										cy="50"
										data-winner={
											winnerId && p.player?.userId === winnerId ? "" : undefined
										}
										fill="none"
										r={R}
										stroke={shadeAt(i)}
										strokeWidth={12}
										style={{
											strokeDasharray: `${Math.max(len - 0.6, 0.1)} ${C}`,
											strokeDashoffset: -offset,
										}}
										transform="rotate(-90 50 50)"
									>
										<title>{sliceTitle(p)}</title>
									</circle>
									{mine ? (
										// The viewer's slice gets an outer marker arc, not another
										// colour (the monochrome primary equals SHADES[0]).
										<circle
											className="pot-slice"
											cx="50"
											cy="50"
											data-viewer-slice=""
											data-winner={
												winnerId && p.player?.userId === winnerId
													? ""
													: undefined
											}
											fill="none"
											r={MARK_R}
											stroke="var(--color-foreground)"
											strokeWidth={1.5}
											style={{
												strokeDasharray: `${Math.max(((len - 0.6) * MARK_R) / R, 0.1)} ${2 * Math.PI * MARK_R}`,
												strokeDashoffset: (-offset * MARK_R) / R,
											}}
											transform="rotate(-90 50 50)"
										/>
									) : null}
								</g>
							);
							offset += len;
							return el;
						})
					: null}
			</g>
			{phase ? (
				<path
					className="pot-pointer"
					d="M50 12 L44.5 1 H55.5 Z"
					fill="var(--color-foreground)"
					stroke="var(--color-card)"
					strokeLinejoin="round"
					strokeWidth="1.5"
				/>
			) : null}
		</svg>
	);
}

/** A drawn round, as it stood just before the draw. */
export interface DrawnRound {
	participants: JackpotParticipant[];
	result: JackpotResult;
	sum: number;
}

/**
 * The draw of the round that has just ended: its wheel runs down and stops
 * on the winner, then the winner is named (`onLanded` runs then, once).
 * When the winner has no slice in the snapshot the result shows at once.
 */
export function JackpotDraw({
	draw,
	viewerId,
	onLanded,
	onDismiss,
}: {
	draw: DrawnRound;
	viewerId: string | null;
	onLanded: () => void;
	onDismiss: () => void;
}) {
	const { participants, result, sum } = draw;
	const winnerId = result.winner?.userId;
	const turn = landingTurn(participants, winnerId, result.round);
	const [landed, setLanded] = useState(false);
	const landedCallback = useRef(onLanded);
	landedCallback.current = onLanded;

	useEffect(() => {
		const land = () => {
			setLanded(true);
			playSfx(result.youWon ? "purchaseBig" : "coin");
			landedCallback.current();
		};
		const timer = window.setTimeout(
			land,
			turn === null || stillPage() ? 0 : LAND_MS
		);
		return () => window.clearTimeout(timer);
	}, [turn, result.youWon]);

	return (
		<div
			className={cn(
				"relative flex flex-col items-center gap-4 rounded-2xl bg-muted/50 p-4 sm:flex-row",
				landed && result.youWon && "bg-success/15"
			)}
		>
			{turn === null ? null : (
				<div className="relative shrink-0">
					<PotDonut
						className="size-32"
						participants={participants}
						phase={landed ? "landed" : "landing"}
						sum={sum}
						turn={turn}
						viewerId={viewerId}
						winnerId={winnerId}
					/>
					{landed && result.youWon ? (
						<ConfettiBurst count={30} spread={140} />
					) : null}
				</div>
			)}
			<div
				aria-atomic="true"
				className="min-w-0 flex-1 space-y-1 text-center sm:text-left"
				role="status"
			>
				<p className="text-muted-foreground text-xs uppercase tracking-wide">
					Super Jackpot #{result.round}
				</p>
				{landed ? (
					<div className="pot-winner space-y-1">
						<p className="flex items-center justify-center gap-2 font-bold font-display text-2xl tabular-nums sm:justify-start">
							<CreditsIcon className="size-6" />
							{formatCredits(result.sum)}
						</p>
						<p className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm sm:justify-start">
							<PlayerChip player={result.winner} />
							<span className="text-muted-foreground">
								{result.youWon ? "You won it" : "won it"} with a{" "}
								{result.chance.toFixed(2)}% chance
							</span>
						</p>
					</div>
				) : (
					<p className="font-bold font-display text-2xl">Drawing…</p>
				)}
			</div>
			{landed ? (
				<Button onClick={onDismiss} size="sm" variant="ghost">
					Dismiss
				</Button>
			) : null}
		</div>
	);
}
