import type { BirthdayWrap } from "@hype/contracts/birthday-gifts";
import { cn } from "@hype/ui/lib/utils";
import { type CSSProperties, useId } from "react";

import "./gift-wrap-art.css";

/*
 * The wrapped present a friend sends on a birthday, in the cake's own
 * thick-outline style (cake.tsx). A plain cream box sits under the paper, so
 * the unwrap has something to show: the bow pops off, the ribbons let go, the
 * paper tears down the middle and falls away, the lid jumps and party bits
 * fly out. All of it is CSS (birthday-gifts.css, `.bgift-art`); the three
 * states are the same drawing, so "opening" ends exactly on "opened".
 */

const INK = "var(--bgift-ink)";
const AMBER = "oklch(0.831 0.139 72)";
const PINK = "oklch(0.699 0.226 351.9)";
const VIOLET = "oklch(0.649 0.189 276)";
const CYAN = "oklch(0.878 0.138 202.9)";
const GREEN = "oklch(0.896 0.184 152.9)";
const LIME = "oklch(0.938 0.2 122.8)";
const CREAM = "#fbf3e4";

/** The drawn papers. Each tile carries its own ground, so a torn piece is whole. */
function WrapPattern({ id, wrap }: { id: string; wrap: BirthdayWrap }) {
	switch (wrap) {
		case "kraft":
			return (
				<pattern height="30" id={id} patternUnits="userSpaceOnUse" width="30">
					<rect fill="#c99c64" height="30" width="30" />
					<path
						d="M4 6l5 1M18 21l5-1M11 27l3-1M24 8l2 2M7 16l2-1"
						stroke="#a67a45"
						strokeLinecap="round"
						strokeWidth="1.8"
					/>
				</pattern>
			);
		case "confetti":
			return (
				<pattern height="44" id={id} patternUnits="userSpaceOnUse" width="44">
					<rect fill={CREAM} height="44" width="44" />
					<g strokeLinecap="round" strokeWidth="4">
						<path d="M6 9l6-3" stroke={PINK} />
						<path d="M29 13l4 5" stroke={AMBER} />
						<path d="M12 31l7 1" stroke={VIOLET} />
						<path d="M33 35l5-3" stroke={GREEN} />
					</g>
					<circle cx="21" cy="19" fill={CYAN} r="3" />
					<circle cx="4" cy="40" fill={AMBER} r="2.4" />
					<circle cx="40" cy="5" fill={VIOLET} r="2.2" />
				</pattern>
			);
		case "stripes":
			return (
				<pattern
					height="26"
					id={id}
					patternTransform="rotate(38)"
					patternUnits="userSpaceOnUse"
					width="26"
				>
					<rect fill={CREAM} height="26" width="26" />
					<rect fill={CYAN} height="26" width="13" />
				</pattern>
			);
		default:
			return (
				<pattern height="44" id={id} patternUnits="userSpaceOnUse" width="44">
					<rect fill="#1f2760" height="44" width="44" />
					<g strokeLinecap="round" strokeWidth="3.4">
						<path d="M7 10l6-3" stroke={CYAN} />
						<path d="M28 15l4 5" stroke={AMBER} />
						<path d="M13 32l7 1" stroke={LIME} />
					</g>
					<circle cx="35" cy="36" fill={CREAM} r="2.4" />
					<circle cx="22" cy="4" fill={GREEN} r="1.8" />
				</pattern>
			);
	}
}

/** Party bits that fly out of the box: where each lands, its turn and colour. */
const BITS: readonly [x: number, y: number, turn: number, fill: string][] = [
	[-78, -34, -200, AMBER],
	[-58, -72, 150, CYAN],
	[-30, -96, -120, PINK],
	[-8, -70, 240, LIME],
	[14, -104, -260, VIOLET],
	[36, -78, 180, AMBER],
	[60, -92, -150, GREEN],
	[80, -44, 220, CYAN],
	[-44, -40, 90, GREEN],
	[46, -38, -90, PINK],
];

export function GiftWrapArt({
	wrap,
	state = "wrapped",
	size = 96,
	className,
}: {
	wrap: BirthdayWrap;
	/** "opening" plays the unwrap once and ends on the "opened" drawing. */
	state?: "wrapped" | "opening" | "opened";
	/** Width and height in px. */
	size?: number;
	className?: string;
}) {
	const id = `bgift-${useId().replaceAll(":", "")}`;
	const paper = `url(#${id}-paper)`;
	// Party night wears the 2026 gradient's green to amber side; the other
	// papers take one flat ribbon colour from the stylesheet.
	const ribbon =
		wrap === "party" ? `url(#${id}-ribbon)` : "var(--bgift-ribbon)";
	return (
		<svg
			aria-hidden="true"
			className={cn("bgift-art", className)}
			data-state={state}
			data-wrap={wrap}
			focusable="false"
			style={{ "--s": `${size}px` } as CSSProperties}
			viewBox="0 0 200 200"
		>
			<defs>
				<WrapPattern id={`${id}-paper`} wrap={wrap} />
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id={`${id}-ribbon`}
					x1="34"
					x2="166"
					y1="0"
					y2="0"
				>
					<stop offset="0" stopColor={CYAN} />
					<stop offset="0.36" stopColor={GREEN} />
					<stop offset="0.66" stopColor={LIME} />
					<stop offset="1" stopColor={AMBER} />
				</linearGradient>
				<radialGradient id={`${id}-glow`}>
					<stop offset="0" stopColor="oklch(0.95 0.1 95)" stopOpacity="0.95" />
					<stop offset="0.5" stopColor={AMBER} stopOpacity="0.5" />
					<stop offset="1" stopColor={AMBER} stopOpacity="0" />
				</radialGradient>
			</defs>

			<ellipse className="bgift-floor" cx="100" cy="184" rx="74" ry="8" />

			<g className="bgift-all">
				{/* The far side of the open box, the light inside it, tissue paper. */}
				<path
					className="bgift-back"
					d="M40 96 47 80h106l7 16Z"
					stroke={INK}
					strokeLinejoin="round"
					strokeWidth="6"
				/>

				<ellipse
					className="bgift-glow"
					cx="100"
					cy="80"
					fill={`url(#${id}-glow)`}
					rx="66"
					ry="52"
				/>
				{/* Tissue paper standing out of the open box. */}
				<path
					className="bgift-tissue"
					d="M44 98 52 76l12 12 10-18 12 16 14-20 12 20 12-16 10 18 12-12 8 22Z"
					stroke={INK}
					strokeLinejoin="round"
					strokeWidth="5"
				/>

				{/* Torn paper left on the floor once it is open. */}
				<g className="bgift-scraps" stroke={INK} strokeLinejoin="round">
					<path
						d="M8 186l10-16 9 6 8-9 9 15-4 6Z"
						fill={paper}
						strokeWidth="5"
					/>
					<path
						d="M160 188l5-14 10 5 6-10 11 13-6 8Z"
						fill={paper}
						strokeWidth="5"
					/>
				</g>

				<g className="bgift-body">
					<path
						className="bgift-box"
						d="M34 94h132v76q0 10-10 10H44q-10 0-10-10Z"
						stroke={INK}
						strokeLinejoin="round"
						strokeWidth="6"
					/>
					<path className="bgift-box-shade" d="M37 94h126v12H37Z" />
					<path
						className="bgift-paper bgift-paper-bl"
						d="M34 94h66l6 10-11 11 10 12-11 12 12 12-10 12 8 10-4 7H44q-10 0-10-10Z"
						fill={paper}
						stroke={INK}
						strokeLinejoin="round"
						strokeWidth="6"
					/>
					<path
						className="bgift-paper bgift-paper-br"
						d="M166 94h-66l6 10-11 11 10 12-11 12 12 12-10 12 8 10-4 7h56q10 0 10-10Z"
						fill={paper}
						stroke={INK}
						strokeLinejoin="round"
						strokeWidth="6"
					/>
					<rect
						className="bgift-ribbon bgift-ribbon-h"
						fill={ribbon}
						height="20"
						stroke={INK}
						strokeWidth="5"
						width="132"
						x="34"
						y="127"
					/>
					<rect
						className="bgift-ribbon bgift-ribbon-v"
						fill={ribbon}
						height="86"
						stroke={INK}
						strokeWidth="5"
						width="26"
						x="87"
						y="94"
					/>
				</g>

				<g className="bgift-top">
					<g className="bgift-lid">
						<rect
							className="bgift-box"
							height="28"
							rx="6"
							stroke={INK}
							strokeWidth="6"
							width="148"
							x="26"
							y="70"
						/>
						<path
							className="bgift-paper bgift-paper-tl"
							d="M32 70h68l5 9-9 10 4 9H32q-6 0-6-6V76q0-6 6-6Z"
							fill={paper}
							stroke={INK}
							strokeLinejoin="round"
							strokeWidth="6"
						/>
						<path
							className="bgift-paper bgift-paper-tr"
							d="M168 70h-68l5 9-9 10 4 9h68q6 0 6-6V76q0-6-6-6Z"
							fill={paper}
							stroke={INK}
							strokeLinejoin="round"
							strokeWidth="6"
						/>
						<rect
							className="bgift-ribbon bgift-ribbon-lid"
							fill={ribbon}
							height="28"
							stroke={INK}
							strokeWidth="5"
							width="26"
							x="87"
							y="70"
						/>
					</g>
					<g
						className="bgift-bow"
						fill={ribbon}
						stroke={INK}
						strokeLinejoin="round"
						strokeWidth="5"
					>
						<path d="M94 68 78 92l12-3 5 8 9-27Z" />
						<path d="M106 68l16 24-12-3-5 8-9-27Z" />
						<path d="M100 66C86 34 50 36 54 58c3 16 30 13 46 8Z" />
						<path d="M100 66c14-32 50-30 46-8-3 16-30 13-46 8Z" />
						<path
							className="bgift-bow-fold"
							d="M100 66C88 50 70 46 64 56M100 66c12-16 30-20 36-10"
							fill="none"
							strokeLinecap="round"
							strokeWidth="4"
						/>
						<rect height="20" rx="6" width="20" x="90" y="55" />
					</g>
				</g>

				<g className="bgift-burst">
					{BITS.map(([x, y, turn, fill], index) => (
						<rect
							className="bgift-bit"
							fill={fill}
							height={index % 3 === 0 ? 10 : 7}
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
							key={index}
							rx={index % 3 === 0 ? 5 : 2}
							stroke={INK}
							strokeWidth="2.5"
							style={
								{
									"--r": `${turn}deg`,
									"--x": `${x}px`,
									"--y": `${y}px`,
								} as CSSProperties
							}
							width={index % 3 === 0 ? 10 : 15}
							x="94"
							y="84"
						/>
					))}
				</g>
			</g>
		</svg>
	);
}
