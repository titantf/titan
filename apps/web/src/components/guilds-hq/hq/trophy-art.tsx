import { cn } from "@hype/ui/lib/utils";

import { MedalDisc, metalOf } from "../parts";
import type { Medal, TrophyKind } from "../types";

const PLACE: Partial<Record<TrophyKind, { medal: Medal; numeral: string }>> = {
	"week-1": { medal: "gold", numeral: "1" },
	"week-2": { medal: "silver", numeral: "2" },
	"week-3": { medal: "bronze", numeral: "3" },
};

export const TROPHY_NAMES: Record<TrophyKind, string> = {
	"gold-contract": "Gold contract",
	"rival-cup": "Rival Cup",
	season: "Season finish",
	"week-1": "1st of the week",
	"week-2": "2nd of the week",
	"week-3": "3rd of the week",
};

const BOX = "h-14 w-12 shrink-0";

/** The Rival Cup: a two-handled cup on a dark foot. */
function Cup({ className }: { className?: string }) {
	const { face, rim } = metalOf("gold");
	return (
		<svg
			aria-hidden="true"
			className={cn(BOX, className)}
			focusable="false"
			viewBox="0 0 40 48"
		>
			<path
				d="M10.5 9H7C4.8 9 3.6 10.3 3.6 12.2C3.6 16.2 6.6 19 10.8 19.4M29.5 9H33C35.2 9 36.4 10.3 36.4 12.2C36.4 16.2 33.4 19 29.2 19.4"
				fill="none"
				stroke={rim}
				strokeWidth="2.4"
			/>
			<path
				d="M10 5H30V16C30 22.5 25.6 27 20 27C14.4 27 10 22.5 10 16Z"
				fill={face}
				stroke={rim}
				strokeWidth="1.4"
			/>
			<path
				d="M14 8.5V16C14 19 15.2 21.4 17 22.8"
				fill="none"
				opacity="0.6"
				stroke="#fff"
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<path d="M18 27H22V34H18Z" fill={rim} />
			<path
				d="M12.5 34H27.5V38H12.5Z"
				fill={face}
				stroke={rim}
				strokeWidth="1.2"
			/>
			<path
				className="text-foreground/80"
				d="M9 38H31V45H9Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** A weekly podium finish: the place on a metal disc, on a stand. */
function PlaceStand({
	className,
	medal,
	numeral,
}: {
	className?: string;
	medal: Medal;
	numeral: string;
}) {
	const { face, rim } = metalOf(medal);
	return (
		<svg
			aria-hidden="true"
			className={cn(BOX, className)}
			focusable="false"
			viewBox="0 0 40 48"
		>
			<path d="M18 28H22V37H18Z" fill={rim} />
			<circle
				cx="20"
				cy="17"
				fill={face}
				r="13.5"
				stroke={rim}
				strokeWidth="1.6"
			/>
			<circle
				cx="20"
				cy="17"
				fill="none"
				opacity="0.5"
				r="10"
				stroke={rim}
				strokeWidth="1"
			/>
			<text
				className="font-display font-extrabold"
				fill={rim}
				fontSize="16"
				textAnchor="middle"
				x="20"
				y="22.6"
			>
				{numeral}
			</text>
			<path
				className="text-foreground/80"
				d="M10 37H30V45H10Z"
				fill="currentColor"
			/>
		</svg>
	);
}

const LEAVES = [0, 1, 2, 3, 4, 5];

/** A season finish: a laurel wreath around a star in the guild colour. */
function Wreath({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn(BOX, className)}
			focusable="false"
			viewBox="0 0 40 48"
		>
			<g className="text-foreground/55" fill="currentColor">
				{LEAVES.flatMap((i) =>
					[-1, 1].map((side) => (
						<ellipse
							cx="20"
							cy="6.5"
							key={`${i}-${side}`}
							rx="2.6"
							ry="5"
							transform={`rotate(${side * (28 + i * 26)} 20 22) rotate(${side * 28} 20 6.5)`}
						/>
					))
				)}
			</g>
			<path
				d="M20 13L22.4 19.3L29 19.6L23.8 23.7L25.6 30.2L20 26.5L14.4 30.2L16.2 23.7L11 19.6L17.6 19.3Z"
				fill="var(--guild)"
			/>
			<path
				className="text-foreground/80"
				d="M12 41H28V45H12Z"
				fill="currentColor"
			/>
		</svg>
	);
}

/** One trophy as a small drawn object. Decoration: its caption names it. */
export function TrophyArt({
	className,
	kind,
}: {
	className?: string;
	kind: TrophyKind;
}) {
	const place = PLACE[kind];
	if (place) {
		return <PlaceStand className={className} {...place} />;
	}
	if (kind === "rival-cup") {
		return <Cup className={className} />;
	}
	if (kind === "season") {
		return <Wreath className={className} />;
	}
	return (
		<span className={cn(BOX, "flex items-end justify-center", className)}>
			<MedalDisc className="h-[52px] w-9" medal="gold" ribbon />
		</span>
	);
}
