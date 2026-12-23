// The picture of each announcement banner: flat poster shapes in three inks
// (--art-1, --art-2, --art-3, set per theme in announce.css). Original
// drawings, inline SVG, decorative only. Parts with a class move a little
// when the banner is hovered (announce.css); nothing here moves on its own.
import type { ReactNode } from "react";

import { MOMENT_ART } from "./announcement-art-moments";
import type { AnnouncementTheme } from "./announcement-kinds";

const A = "var(--art-1)";
const B = "var(--art-2)";
const C = "var(--art-3)";

const round = (n: number) => Math.round(n * 10) / 10;

/** Points of a star or burst: `points` tips at `outer`, valleys at `inner`. */
function burst(points: number, outer: number, inner: number, turn = 0): string {
	const out: string[] = [];
	for (let i = 0; i < points * 2; i += 1) {
		const r = i % 2 === 0 ? outer : inner;
		const a = (Math.PI * i) / points + turn - Math.PI / 2;
		out.push(`${round(Math.cos(a) * r)},${round(Math.sin(a) * r)}`);
	}
	return out.join(" ");
}

const ROSETTE = burst(16, 60, 52);
const STAR = burst(5, 24, 10);
const BOOM = burst(11, 78, 44, 0.2);
const BOOM_INNER = burst(9, 50, 28, 0.5);
const GEAR = burst(10, 46, 36);
const GEAR_SMALL = burst(8, 26, 19, 0.3);

const FLAME =
	"M50 0 C58 28 88 46 88 86 C88 116 71 140 50 140 C29 140 12 116 12 86 C12 66 22 54 30 42 C32 58 38 64 44 66 C40 44 42 20 50 0 Z";
const TICKET =
	"M10 0 H140 a10 10 0 0 1 10 10 V25 a10 10 0 0 0 0 20 V60 a10 10 0 0 1 -10 10 H10 a10 10 0 0 1 -10 -10 V45 a10 10 0 0 0 0 -20 V10 a10 10 0 0 1 10 -10 Z";
const HEART =
	"M16 29 C4 20 0 13 0 8 A8 8 0 0 1 16 6 A8 8 0 0 1 32 8 C32 13 28 20 16 29 Z";
const BUST =
	"M-26 44 C-26 22 -14 14 0 14 C14 14 26 22 26 44 Z M0 8 A14 14 0 1 0 0 -20 A14 14 0 1 0 0 8 Z";

const SPOKES = [0, 60, 120];
const TICKS = [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330];

/** Paper bits thrown around a finished challenge's rosette. */
const CONFETTI = [
	{ fill: B, turn: 20, x: -92, y: -52 },
	{ fill: C, turn: -30, x: -80, y: -8 },
	{ fill: A, turn: 55, x: -96, y: 34 },
	{ fill: C, turn: 10, x: -70, y: 66 },
	{ fill: B, turn: -40, x: 70, y: -64 },
	{ fill: A, turn: 30, x: -58, y: -66 },
];

function Rosette({ mark }: { mark: "star" | "check" }) {
	return (
		<g transform="translate(112 74)">
			{mark === "check" ? (
				<g className="ann-pop ann-confetti">
					{CONFETTI.map((bit) => (
						<rect
							fill={bit.fill}
							height="5"
							key={`${bit.x}-${bit.y}`}
							rx="1.5"
							transform={`rotate(${bit.turn} ${bit.x} ${bit.y})`}
							width="12"
							x={bit.x - 6}
							y={bit.y - 2.5}
						/>
					))}
				</g>
			) : null}
			<path d="M-34 30 L-52 96 L-28 82 L-14 100 L2 36 Z" fill={B} />
			<path d="M34 30 L52 96 L28 82 L14 100 L-2 36 Z" fill={B} />
			<g className="ann-spin">
				<polygon fill={A} points={ROSETTE} />
			</g>
			<circle fill={C} r="43" />
			<circle fill="none" r="36" stroke={A} strokeWidth="2" />
			{mark === "star" ? (
				<polygon fill={A} points={STAR} />
			) : (
				<path
					d="M-18 1 L-6 14 L19 -13"
					fill="none"
					stroke={A}
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth="9"
				/>
			)}
		</g>
	);
}

function SafeDoor() {
	return (
		<g>
			<rect fill={B} height="144" rx="16" width="144" x="34" y="8" />
			<rect fill={A} height="122" rx="9" width="122" x="45" y="19" />
			<rect fill={C} height="24" rx="4" width="13" x="27" y="30" />
			<rect fill={C} height="24" rx="4" width="13" x="27" y="106" />
			<circle cx="106" cy="80" fill={B} r="46" />
			<circle cx="106" cy="80" fill={A} r="38" />
			<g stroke={B} strokeLinecap="round" strokeWidth="3">
				{TICKS.map((turn) => (
					<path
						d="M106 46 V52"
						key={turn}
						transform={`rotate(${turn} 106 80)`}
					/>
				))}
			</g>
			<g className="ann-turn">
				{SPOKES.map((turn) => (
					<rect
						fill={C}
						height="9"
						key={turn}
						rx="4.5"
						transform={`rotate(${turn} 106 80)`}
						width="62"
						x="75"
						y="75.5"
					/>
				))}
				<circle cx="106" cy="80" fill={C} r="12" />
				<circle cx="106" cy="80" fill={B} r="4.5" />
			</g>
		</g>
	);
}

const COINS = [
	{ count: 4, x: 30 },
	{ count: 6, x: 68 },
	{ count: 3, x: 106 },
].flatMap((stack) =>
	Array.from({ length: stack.count }, (_, level) => ({
		id: `${stack.x}-${level}`,
		x: stack.x,
		y: 150 - level * 9,
	}))
);

function Coins() {
	return (
		<g className="ann-rise">
			{COINS.map((coin) => (
				<g key={coin.id}>
					<ellipse cx={coin.x} cy={coin.y} fill={B} rx="19" ry="7.5" />
					<ellipse cx={coin.x} cy={coin.y - 3} fill={C} rx="19" ry="7.5" />
				</g>
			))}
		</g>
	);
}

function Gear({ points, hole }: { points: string; hole: number }) {
	return (
		<>
			<polygon points={points} />
			<circle fill="var(--ann-bg)" r={hole} />
		</>
	);
}

const ART: Record<AnnouncementTheme, ReactNode> = {
	...MOMENT_ART,
	box: (
		<g>
			<path d="M40 64 L100 44 L160 64 L100 84 Z" fill={A} />
			<path d="M40 64 V128 L100 150 V84 Z" fill={B} />
			<path d="M160 64 V128 L100 150 V84 Z" fill={A} />
			<path d="M40 64 L22 46 L82 26 L100 44 Z" fill={B} />
			<path d="M160 64 L178 46 L118 26 L100 44 Z" fill={B} />
			<text
				className="ann-pop"
				fill={C}
				fontSize="56"
				fontWeight="800"
				textAnchor="middle"
				x="131"
				y="130"
			>
				?
			</text>
		</g>
	),
	challenge: <Rosette mark="star" />,
	"challenge-done": <Rosette mark="check" />,
	giveaway: (
		<g>
			<rect fill={A} height="74" rx="5" width="116" x="42" y="78" />
			<rect fill={B} height="74" width="22" x="89" y="78" />
			<g className="ann-lid">
				<rect fill={A} height="24" rx="5" width="132" x="34" y="58" />
				<rect fill={B} height="24" width="22" x="89" y="58" />
				<path d="M100 58 C74 22 44 30 52 48 C56 58 80 60 100 58 Z" fill={B} />
				<path
					d="M100 58 C126 22 156 30 148 48 C144 58 120 60 100 58 Z"
					fill={B}
				/>
				<circle cx="100" cy="56" fill={C} r="8" />
			</g>
			<rect fill={C} height="5" opacity="0.35" width="116" x="42" y="82" />
		</g>
	),
	lottery: (
		<g>
			<g transform="translate(38 14) rotate(10)">
				<path d={TICKET} fill={B} />
			</g>
			<g transform="translate(22 62) rotate(-8)">
				<g className="ann-tilt">
					<path d={TICKET} fill={A} />
					<path
						d="M108 6 V64"
						stroke={C}
						strokeDasharray="5 5"
						strokeWidth="2.5"
					/>
					<polygon
						fill={B}
						points={STAR}
						transform="translate(129 35) scale(0.6)"
					/>
					<rect
						fill={C}
						height="8"
						opacity="0.9"
						rx="4"
						width="62"
						x="18"
						y="18"
					/>
					<rect
						fill={C}
						height="6"
						opacity="0.6"
						rx="3"
						width="74"
						x="18"
						y="34"
					/>
					<rect
						fill={C}
						height="6"
						opacity="0.6"
						rx="3"
						width="46"
						x="18"
						y="46"
					/>
				</g>
			</g>
		</g>
	),
	marriage: (
		<g>
			<circle cx="82" cy="98" fill="none" r="38" stroke={A} strokeWidth="11" />
			<circle cx="128" cy="98" fill="none" r="38" stroke={C} strokeWidth="11" />
			<path
				d="M82 60 A38 38 0 0 1 120 98"
				fill="none"
				stroke={A}
				strokeWidth="11"
			/>
			<g className="ann-pop">
				<path d={HEART} fill={B} transform="translate(86 8) scale(1.15)" />
			</g>
		</g>
	),
	news: (
		<g>
			<rect
				fill={B}
				height="120"
				rx="6"
				transform="rotate(8 110 80)"
				width="104"
				x="64"
				y="22"
			/>
			<g transform="rotate(-5 100 80)">
				<g className="ann-tilt">
					<rect fill={C} height="124" rx="6" width="108" x="42" y="18" />
					<rect fill={A} height="14" rx="3" width="84" x="54" y="30" />
					<rect
						fill={A}
						height="40"
						opacity="0.28"
						rx="3"
						width="84"
						x="54"
						y="52"
					/>
					<rect
						fill={A}
						height="5"
						opacity="0.6"
						rx="2.5"
						width="84"
						x="54"
						y="102"
					/>
					<rect
						fill={A}
						height="5"
						opacity="0.6"
						rx="2.5"
						width="84"
						x="54"
						y="113"
					/>
					<rect
						fill={A}
						height="5"
						opacity="0.6"
						rx="2.5"
						width="52"
						x="54"
						y="124"
					/>
				</g>
			</g>
		</g>
	),
	notice: (
		<g>
			<rect fill={B} height="32" rx="5" width="22" x="40" y="64" />
			<path d="M58 66 L126 36 V124 L58 94 Z" fill={A} />
			<g
				className="ann-pop"
				fill="none"
				stroke={A}
				strokeLinecap="round"
				strokeWidth="8"
			>
				<path d="M142 62 A26 26 0 0 1 142 98" />
				<path d="M156 44 A48 48 0 0 1 156 116" opacity="0.6" />
			</g>
		</g>
	),
	party: (
		<g>
			<path d={BUST} fill={B} transform="translate(52 96) scale(1.15)" />
			<path d={BUST} fill={B} transform="translate(152 96) scale(1.15)" />
			<g className="ann-pop">
				<path d={BUST} fill={A} transform="translate(102 84) scale(1.6)" />
			</g>
		</g>
	),
	patch: (
		<g>
			<g transform="translate(92 70)">
				<g className="ann-spin" fill={A}>
					<Gear hole={17} points={GEAR} />
				</g>
			</g>
			<g transform="translate(152 118)">
				<g className="ann-spin-back" fill={B}>
					<Gear hole={9} points={GEAR_SMALL} />
				</g>
			</g>
		</g>
	),
	plus: (
		<g
			className="ann-rise"
			fill="none"
			stroke={A}
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth="15"
		>
			<path d="M58 132 L104 92 L150 132" opacity="0.45" />
			<path d="M58 96 L104 56 L150 96" opacity="0.7" />
			<path d="M58 60 L104 20 L150 60" />
		</g>
	),
	raid: (
		<g>
			<g transform="translate(96 4) scale(1.12)">
				<g className="ann-flick">
					<path d={FLAME} fill={B} />
				</g>
			</g>
			<g transform="translate(40 66) scale(0.7)">
				<g className="ann-flick-b">
					<path d={FLAME} fill={B} />
				</g>
			</g>
			<g transform="translate(116 44) scale(0.84)">
				<g className="ann-flick-b">
					<path d={FLAME} fill={A} />
				</g>
			</g>
			<g transform="translate(134 92) scale(0.5)">
				<g className="ann-flick">
					<path d={FLAME} fill={C} />
				</g>
			</g>
			<circle cx="52" cy="40" fill={A} r="4" />
			<circle cx="80" cy="18" fill={C} r="3" />
			<circle cx="30" cy="72" fill={C} r="2.5" />
		</g>
	),
	safe: <SafeDoor />,
	"safe-boom": (
		<g transform="translate(104 80)">
			<g className="ann-pop">
				<polygon fill={A} points={BOOM} />
				<polygon fill={C} points={BOOM_INNER} />
			</g>
			<g transform="rotate(14) scale(0.36) translate(-106 -80)">
				<SafeDoor />
			</g>
			<path d="M-84 -52 l14 4 l-9 10 Z" fill={B} />
			<path d="M70 -66 l12 8 l-13 5 Z" fill={B} />
			<path d="M78 50 l14 -3 l-6 12 Z" fill={B} />
		</g>
	),
	"safe-open": (
		<g>
			<g transform="translate(8 -6)">
				<SafeDoor />
			</g>
			<Coins />
		</g>
	),
};

/** The drawing of a theme, to sit at the right edge of its banner. */
export function AnnouncementArt({ theme }: { theme: AnnouncementTheme }) {
	return (
		<svg
			aria-hidden="true"
			className="ann-art-svg"
			focusable="false"
			preserveAspectRatio="xMaxYMid meet"
			viewBox="0 0 200 160"
		>
			{ART[theme]}
		</svg>
	);
}
