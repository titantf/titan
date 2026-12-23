// The pictures of a player's big moments (#755), part of announcement-art.tsx:
// the same flat poster shapes in the three inks of the theme, original
// drawings. The classes move a little on hover (announce-motion.css).
import type { ReactNode } from "react";

import type { AnnouncementTheme } from "./announcement-kinds";

const A = "var(--art-1)";
const B = "var(--art-2)";
const C = "var(--art-3)";

const STAR =
	"0,-24 5.9,-8.1 22.8,-7.4 9.5,3.1 14.1,19.4 0,10 -14.1,19.4 -9.5,3.1 -22.8,-7.4 -5.9,-8.1";
const FLAME =
	"M50 0 C58 28 88 46 88 86 C88 116 71 140 50 140 C29 140 12 116 12 86 C12 66 22 54 30 42 C32 58 38 64 44 66 C40 44 42 20 50 0 Z";

/** A stack of chips: x of its middle, how many. */
const CHIPS = [
	{ count: 5, x: 44 },
	{ count: 8, x: 92 },
	{ count: 4, x: 140 },
].flatMap(({ count, x }) =>
	Array.from({ length: count }, (_, level) => ({
		id: `${x}-${level}`,
		x,
		y: 148 - level * 10,
	}))
);

const STEPS = [
	{ height: 26, x: 36 },
	{ height: 50, x: 72 },
	{ height: 76, x: 108 },
	{ height: 104, x: 144 },
];

export const MOMENT_ART = {
	achievement: (
		<g transform="translate(116 80)">
			<circle fill="none" r="58" stroke={B} strokeWidth="12" />
			<circle fill="none" r="34" stroke={B} strokeWidth="10" />
			<circle fill={A} r="14" />
			<g className="ann-tilt">
				<path
					d="M4 -4 L54 -54"
					fill="none"
					stroke={C}
					strokeLinecap="round"
					strokeWidth="7"
				/>
				<path d="M48 -48 L50 -72 L66 -60 L78 -44 L54 -42 Z" fill={A} />
			</g>
		</g>
	),
	battlepass: (
		<g>
			<g className="ann-rise">
				<path d="M62 14 H160 V120 L111 146 L62 120 Z" fill={B} />
				<path d="M74 26 H148 V112 L111 132 L74 112 Z" fill={A} />
			</g>
			<g transform="translate(111 72) scale(1.35)">
				<g className="ann-pop">
					<polygon fill={C} points={STAR} />
				</g>
			</g>
		</g>
	),
	"big-win": (
		<g>
			<g className="ann-rise">
				{CHIPS.map((chip) => (
					<g key={chip.id}>
						<ellipse cx={chip.x} cy={chip.y} fill={B} rx="22" ry="8.5" />
						<ellipse cx={chip.x} cy={chip.y - 3} fill={A} rx="22" ry="8.5" />
					</g>
				))}
			</g>
			<g transform="translate(150 50) scale(1.4)">
				<g className="ann-spin">
					<polygon fill={C} points={STAR} />
				</g>
			</g>
		</g>
	),
	level: (
		<g>
			{STEPS.map((step) => (
				<rect
					fill={step.x === 144 ? A : B}
					height={step.height}
					key={step.x}
					width="30"
					x={step.x}
					y={150 - step.height}
				/>
			))}
			<g className="ann-rise">
				<path
					d="M44 92 L92 48 M66 46 H94 V74"
					fill="none"
					stroke={C}
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth="9"
				/>
			</g>
		</g>
	),
	"rare-find": (
		<g transform="translate(112 82)">
			<g className="ann-pop">
				<path d="M-34 -46 H34 L60 -12 L0 58 L-60 -12 Z" fill={A} />
				<path d="M-34 -46 L-22 -12 H-60 Z M34 -46 L22 -12 H60 Z" fill={B} />
				<path d="M-22 -12 H22 L0 58 Z" fill={C} />
			</g>
			<g transform="translate(62 -50) scale(0.55)">
				<polygon fill={C} points={STAR} />
			</g>
		</g>
	),
	rebirth: (
		<g>
			<circle cx="110" cy="92" fill="none" r="52" stroke={B} strokeWidth="10" />
			<g transform="translate(72 20) scale(0.76)">
				<g className="ann-flick">
					<path d={FLAME} fill={A} />
				</g>
			</g>
			<g
				className="ann-rise"
				fill="none"
				stroke={C}
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="7"
			>
				<path d="M44 44 l12 -14 l12 14" />
				<path d="M154 34 l10 -12 l10 12" />
			</g>
			<g transform="translate(168 124) scale(0.6)">
				<polygon fill={C} points={STAR} />
			</g>
		</g>
	),
	title: (
		<g transform="translate(112 84)">
			<path d="M-28 14 L-44 70 L-22 58 L-8 74 L0 30 Z" fill={B} />
			<path d="M28 14 L44 70 L22 58 L8 74 L0 30 Z" fill={B} />
			<circle cy="-14" fill={A} r="46" />
			<circle cy="-14" fill="none" r="36" stroke={C} strokeWidth="4" />
			<g transform="translate(0 -14)">
				<g className="ann-pop">
					<polygon fill={C} points={STAR} />
				</g>
			</g>
		</g>
	),
} satisfies Partial<Record<AnnouncementTheme, ReactNode>>;
