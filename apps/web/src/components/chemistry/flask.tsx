"use client";

import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import { qualityColor } from "@/lib/items";

/** Flask outline: a neck on a round body (viewBox 0 0 120 160). */
const FLASK_PATH = "M48 6 H72 V58.5 A49.5 49.5 0 1 1 48 58.5 Z";
const EMPTY_Y = 155.5;
const FULL_Y = 58.5;

/** Bubbles rising in a full flask (x, delay in s). */
const BUBBLES: [number, number][] = [
	[44, 0],
	[60, 0.6],
	[76, 1.1],
	[52, 1.6],
	[68, 2.1],
];

/**
 * A Chemistry Set as a flask on the bench: the liquid level is the progress,
 * tinted in the set's rarity colour. The level animates when copies are
 * poured in (static under reduced motion); a full flask bubbles.
 */
export function Flask({
	added,
	className,
	needed,
	rarity,
}: {
	added: number;
	className?: string;
	needed: number;
	rarity: string;
}) {
	const clipId = useId();
	const progress = needed > 0 ? Math.min(1, added / needed) : 0;
	const level = EMPTY_Y - (EMPTY_Y - FULL_Y) * progress;
	const full = progress >= 1;
	const color = qualityColor(rarity);
	return (
		<svg
			aria-hidden="true"
			className={cn("h-auto w-full", className)}
			viewBox="0 0 120 160"
		>
			<defs>
				<clipPath id={clipId}>
					<path d={FLASK_PATH} />
				</clipPath>
			</defs>
			<g clipPath={`url(#${clipId})`}>
				<rect className="fill-muted" height="160" width="120" x="0" y="0" />
				<rect
					className="transition-transform duration-700 ease-out motion-reduce:transition-none"
					fill={color}
					height="160"
					style={{ transform: `translateY(${level}px)` }}
					width="120"
					x="0"
					y="0"
				/>
				{full
					? BUBBLES.map(([x, delay]) => (
							<circle
								className="fill-background/70 motion-reduce:hidden"
								cx={x}
								cy="150"
								key={x}
								r="3.5"
							>
								<animate
									attributeName="cy"
									begin={`${delay}s`}
									dur="2.6s"
									from="150"
									repeatCount="indefinite"
									to="64"
								/>
							</circle>
						))
					: null}
			</g>
			<path
				className="fill-none stroke-foreground/70"
				d={FLASK_PATH}
				strokeLinejoin="round"
				strokeWidth="3"
			/>
			<path
				className="stroke-foreground/70"
				d="M42 6 H78"
				strokeLinecap="round"
				strokeWidth="4"
			/>
		</svg>
	);
}
