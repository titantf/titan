import type { ReactNode } from "react";

import styles from "./legends-comic.module.css";
import type { LegendGlyph } from "./legends-data";
import { LegendGlyphArt, TitanCrest } from "./legends-glyphs";

/*
 * The drawing kit of the prologue comic, and its first two panels. Shapes
 * are data: a Fill is [path, colour, opacity?], a Stroke adds a width.
 */

export const C = {
	blu: "#5b87a6",
	cream: "#f6ead0",
	ember: "#ef8a4e",
	floor: "#140f26",
	gold: "#e9c47a",
	ink: "#120d1f",
	night: "#0b0a1a",
	rat: "#857a92",
	red: "#b8413e",
	skin: "#d9a27c",
	stone: "#2a2040",
	tail: "#c48b8b",
	trousers: "#3b3044",
	violet: "#1a1430",
	wood: "#4a2f2a",
} as const;

export type Fill = readonly [d: string, fill: string, opacity?: number];
export type Stroke = readonly [d: string, c: string, w: number, o?: number];
type Team = "blu" | "red";
type Hat = "beanie" | "cap" | "helmet" | "none" | "stack" | "tophat";
type Pose = "kneel" | "reach" | "run" | "stand";
type Line = readonly [number, number, number, number];

export const box = (x: number, y: number, w: number, h: number) =>
	`M${x} ${y}h${w}v${h}h${-w}Z`;

export const oval = (cx: number, cy: number, rx: number, ry: number) =>
	`M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;

export const circ = (cx: number, cy: number, r: number) => oval(cx, cy, r, r);

/** Dust and snow from a fixed seed, so server and browser draw the same. */
export function scatter(count: number, seed: number, area: Line): Fill[] {
	let n = seed;
	const rand = () => {
		n = (n * 16_807) % 2_147_483_647;
		return n / 2_147_483_647;
	};
	const [x, y, w, h] = area;
	return Array.from({ length: count }, (): Fill => {
		const at = circ(x + rand() * w, y + rand() * h, 0.8 + rand() * 1.6);
		return [at, C.cream, 0.2 + rand() * 0.5];
	});
}

export function Fills({ list }: { list: readonly Fill[] }) {
	return (
		<>
			{list.map(([d, f, o]) => (
				<path d={d} fill={f} key={f + d} opacity={o} />
			))}
		</>
	);
}

export function Strokes({ list }: { list: readonly Stroke[] }) {
	return (
		<g fill="none" strokeLinecap="round" strokeLinejoin="round">
			{list.map(([d, c, w, o]) => (
				<path d={d} key={c + d} opacity={o} stroke={c} strokeWidth={w} />
			))}
		</g>
	);
}

type View = "square" | "wide";

/** A panel's drawing; the story is told again in text for readers. */
export function Frame(props: { children: ReactNode; view: View }) {
	return (
		<svg
			aria-hidden="true"
			className={styles.art}
			focusable="false"
			preserveAspectRatio="xMidYMid slice"
			viewBox={props.view === "wide" ? "0 0 800 400" : "0 0 400 400"}
		>
			{props.children}
		</svg>
	);
}

const WEB: readonly Stroke[] = [
	["M0 0L70 8M0 0L52 40M0 0L22 64M0 0L4 74", C.cream, 1.2],
	["M21 2.4Q14 6 15.6 12Q9 14 6.6 19.2Q3 20 1.2 22.2", C.cream, 1.2],
	["M42 4.8Q30 13 31.2 24Q18 28 13.2 38.4Q6 40 2.4 44.4", C.cream, 1.2],
	["M63 7.2Q46 20 46.8 36Q28 44 19.8 57.6Q9 60 3.6 66.6", C.cream, 1.2],
];

/** A cobweb drawn into a top left corner; mirror it with the transform. */
export function Cobweb({ at }: { at: string }) {
	return (
		<g opacity="0.4" transform={at}>
			<Strokes list={WEB} />
		</g>
	);
}

const LED = [C.gold, C.ember, C.blu] as const;

/** A server rack, 80 by 250, its top left corner at (x, 70). */
export function rack(x: number, lit: boolean): Fill[] {
	const slots = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => 84 + i * 29);
	const led = (n: number) => (lit ? (LED[n % 3] ?? C.gold) : "#2e2546");
	return [
		[box(x, 70, 80, 250), "#251d40"],
		[box(x + 68, 70, 12, 250), "#1b1430"],
		[slots.map((y) => box(x + 8, y, 56, 20)).join(""), "#151026"],
		[slots.map((y) => box(x + 36, y + 8.5, 22, 3)).join(""), "#2a2244"],
		...slots.flatMap((y, i): Fill[] => [
			[circ(x + 18, y + 10, 3), led(i + x / 10)],
			[circ(x + 28, y + 10, 3), led(i * 2 + x / 10 + 1)],
		]),
	];
}

const SHADE: Record<Team, string> = { blu: "#41678a", red: "#8c2f2d" };

/** Legs for each pose, feet on the origin, facing right. */
const LEGS: Record<Pose, string> = {
	kneel: "M-12 -30H12L27 -22V0H18V-13L1 -15L-2 0H-28V-7L-12 -10Z",
	reach: "M-13 0L-11 -44H11L13 0H4L0 -26L-4 0Z",
	run: "M-28 -4L-10 -44H10L26 -8L18 -1L2 -26L-18 2Z",
	stand: "M-13 0L-11 -44H11L13 0H4L0 -26L-4 0Z",
};

/** Shoulder to hand, for the rear arm and the front arm. */
const REAR: Record<Pose, Line> = {
	kneel: [-14, -80, -22, -54],
	reach: [-14, -80, -19, -50],
	run: [-13, -80, -30, -60],
	stand: [-14, -80, -19, -50],
};
const FRONT: Record<Pose, Line> = {
	kneel: [13, -80, 36, -62],
	reach: [13, -82, 24, -120],
	run: [13, -80, 34, -62],
	stand: [14, -80, 19, -50],
};

const HATS: Record<Hat, (team: Team) => readonly Fill[]> = {
	beanie: () => [
		["M-13 -101C-13 -125 13 -125 13 -101Z", "#2c2440"],
		[box(-14, -106, 28, 6), "#40355e"],
		[circ(0, -123, 4.5), C.gold],
	],
	cap: (team) => [
		["M-12 -103C-12 -119 12 -119 12 -103Z", C[team]],
		["M6 -106H24Q27 -103 23 -101H6Z", C.ink],
	],
	helmet: () => [
		["M-14 -102C-14 -123 14 -123 14 -102Z", "#5d6448"],
		[box(-17, -104, 34, 4), "#454b33"],
	],
	none: () => [
		["M-12 -103C-9 -116 9 -116 12 -103C5 -108 -5 -108 -12 -103Z", "#3a2a22"],
	],
	stack: () => [],
	tophat: () => [
		[box(-17, -111, 34, 4), C.ink],
		[box(-11, -138, 22, 28), C.ink],
		[box(-11, -116, 22, 5), C.gold],
	],
};

/** Four hats on one head, from the bottom up. */
const STACK = [
	{ hat: "helmet", t: "translate(0 0)" },
	{ hat: "beanie", t: "translate(0 -17)" },
	{ hat: "cap", t: "translate(0 -37)" },
	{ hat: "tophat", t: "translate(2 -46) rotate(7 0 -110)" },
] as const;

function torso(team: Team, hat: Hat, flat: boolean): Fill[] {
	return [
		["M-15 -42L-17 -84Q0 -93 17 -84L15 -42Z", C[team]],
		["M4 -42L6 -89Q13 -87 17 -84L15 -42Z", "#000", 0.2],
		[box(-16, -47, 32, 5), C.trousers],
		[box(-3, -47, 6, 5), C.gold],
		[box(-5, -93, 10, 8), C.skin],
		[circ(0, -100, 12), C.skin],
		["M11 -102L16 -97L11 -96Z", C.skin],
		["M-12 -99A12 12 0 0 0 12 -99Z", "#000", 0.12],
		[flat ? box(3, -102, 7, 2) : circ(6, -101, 2), C.ink],
		...HATS[hat](team),
	];
}

/** An arm as a flat band from shoulder to hand, with the hand on the end. */
function limb([x1, y1, x2, y2]: Line, color: string): Fill[] {
	const k = 5 / Math.hypot(x2 - x1, y2 - y1);
	const [nx, ny] = [(y1 - y2) * k, (x2 - x1) * k];
	const band = `M${x1 + nx} ${y1 + ny}L${x2 + nx} ${y2 + ny}L${x2 - nx} ${y2 - ny}L${x1 - nx} ${y1 - ny}Z`;
	return [
		[band, color],
		[circ(x1, y1, 5), color],
		[circ(x2, y2, 5.5), C.skin],
	];
}

/** A flag on a pole in the front hand, trailing behind the runner. */
function banner([, , hx, hy]: Line, team: Team): Fill[] {
	return [
		[box(hx - 2, hy - 98, 4, 124), "#6b4a2e"],
		[`M${hx} ${hy - 96}h-48l10 17l-10 17h48z`, C[team]],
		[box(hx - 42, hy - 90, 40, 5), C.gold],
	];
}

interface MercProps {
	banner?: boolean;
	flat?: boolean;
	flip?: boolean;
	hat?: Hat;
	pose?: Pose;
	s?: number;
	shadow?: boolean;
	team: Team;
	x: number;
	y: number;
}

/** A runner for the crowd scenes. Flags: b holds a banner, d dark, f flipped. */
export function runner(
	x: number,
	y: number,
	s: number,
	team: Team,
	hat: Hat,
	flags = ""
): MercProps {
	const [holdsBanner, flip] = [flags.includes("b"), flags.includes("f")];
	const shadow = flags.includes("d");
	return {
		banner: holdsBanner,
		flip,
		hat,
		pose: "run",
		s,
		shadow,
		team,
		x,
		y,
	};
}

/**
 * A merc of our own design: flat team colours and a hat, feet on (x, y),
 * facing right unless flipped. `shadow` paints them as one dark shape against
 * bright light; `flat` gives them the deadpan eyes.
 */
export function Merc(p: MercProps) {
	const { flip, hat = "none", pose = "stand", s = 1, team } = p;
	const paint = (list: readonly Fill[]) =>
		p.shadow ? list.map(([d]): Fill => [d, C.ink]) : list;
	const upper = [
		...limb(REAR[pose], SHADE[team]),
		...torso(team, hat, p.flat === true),
		...(p.banner ? banner(FRONT[pose], team) : []),
		...limb(FRONT[pose], C[team]),
	];
	return (
		<g transform={`translate(${p.x} ${p.y}) scale(${flip ? -s : s} ${s})`}>
			<path d={LEGS[pose]} fill={p.shadow ? C.ink : C.trousers} />
			<g transform={pose === "kneel" ? "translate(0 14)" : undefined}>
				<Fills list={paint(upper)} />
				{hat === "stack" ? (
					<g transform="rotate(-5 0 -104)">
						{STACK.map((layer) => (
							<g key={layer.hat} transform={layer.t}>
								<Fills list={paint(HATS[layer.hat](team))} />
							</g>
						))}
					</g>
				) : null}
			</g>
		</g>
	);
}

/* 1. The server room, the night the lights went out. */

const LIGHTS: readonly Fill[] = [
	[box(0, 0, 800, 400), C.violet],
	[box(0, 320, 800, 80), C.floor],
	...[40, 130, 220, 310].flatMap((x) => rack(x, x < 200)),
	[box(519, 0, 3, 44), C.ink],
	["M500 60L540 60L532 44H508Z", "#3a3550"],
	["M504 60L536 60L660 340L380 340Z", C.cream, 0.08],
	[oval(520, 342, 150, 16), C.cream, 0.07],
	[circ(520, 62, 6), C.gold],
	[circ(736, 78, 26), "#2e2648"],
	[circ(736, 78, 21), C.cream],
	[box(600, 112, 76, 120), "#3a3352"],
	[box(662, 116, 12, 112), "#2c2642"],
	[box(623, 140, 18, 60), "#211b35"],
	["M642 204L632 218H640L634 228L648 212H640Z", C.gold],
];

const LIGHTS_LINES: readonly Stroke[] = [
	["M736 78L751 73", C.ink, 2.5],
	["M736 78L746 79", C.ink, 4],
	["M330 318C380 344 470 348 560 346C620 344 650 330 652 232", C.ink, 6],
	["M632 176L600 150", "#8a8399", 8],
	["M580 124Q568 150 578 178M568 134Q560 152 566 170", C.cream, 3, 0.55],
];

const LIGHTS_KNOBS: readonly Fill[] = [
	[circ(632, 176, 6), C.ink],
	[circ(598, 148, 9), C.ember],
];

export function LightsOut() {
	return (
		<Frame view="wide">
			<Fills list={LIGHTS} />
			<g opacity="0.55" transform="translate(736 214) scale(0.6)">
				<TitanCrest />
			</g>
			<Strokes list={LIGHTS_LINES} />
			<Fills list={LIGHTS_KNOBS} />
			<Merc hat="helmet" pose="reach" s={1.55} team="red" x={556} y={338} />
		</Frame>
	);
}

/* 2. The hall of banners gone to dust, and Gerald asleep on the keys. */

const HALL_BANNERS: readonly { glyph: LegendGlyph; team: Team; x: number }[] = [
	{ glyph: "sun", team: "red", x: 56 },
	{ glyph: "compass", team: "blu", x: 166 },
	{ glyph: "heart", team: "red", x: 276 },
];

const FADED: Record<Team, string> = { blu: "#3d4f60", red: "#633539" };

const KEYS = Array.from(
	{ length: 13 },
	(_, k) => box(212 + k * 10, 279, 7, 3) + box(208 + k * 10.5, 285, 8, 3)
).join("");

const HALL: readonly Fill[] = [
	[box(0, 0, 400, 400), C.violet],
	["M300 0H360L300 300H200Z", C.cream, 0.06],
	[box(0, 0, 26, 400), "#221a3b"],
	[box(374, 0, 26, 400), "#221a3b"],
	[box(30, 40, 340, 6), C.ink],
];

const DESK: readonly Fill[] = [
	[box(0, 300, 400, 100), "#120d22"],
	[box(130, 292, 270, 12), "#4a3038"],
	[box(140, 304, 250, 96), "#33212a"],
	[box(152, 266, 20, 26), "#5b5470"],
	["M196 292L206 276H344L352 292Z", "#2b2440"],
	[KEYS, "#433a5e"],
];

const DESK_LINES: readonly Stroke[] = [
	["M152 272h-6a6 6 0 0 0 0 12h6", "#5b5470", 4],
	["M306 278C324 280 328 292 316 298C310 302 314 308 322 306", C.tail, 3],
];

/** Gerald, curled up asleep; drawn around his middle so he can breathe. */
const SLEEPER: readonly Fill[] = [
	[oval(0, -12, 32, 15), C.rat],
	[oval(2, -6, 26, 7), "#6c627a"],
	[oval(-30, -8, 13, 9), C.rat],
	[circ(-24, -18, 7), C.rat],
	[circ(-24, -18, 4), C.tail],
	[circ(-42, -7, 2.5), C.tail],
	["M-35 -10q4 3 8 0q-4 1.5 -8 0Z", C.ink],
];

const HALL_MOTES = scatter(22, 11, [210, 20, 140, 270]);

export function Dust() {
	return (
		<Frame view="square">
			<Fills list={HALL} />
			{HALL_BANNERS.map((b) => (
				<g key={b.x} transform={`translate(${b.x} 46)`}>
					<path d="M0 0h68v150l-34 -20l-34 20z" fill={FADED[b.team]} />
					<path d={box(0, 0, 68, 10)} fill="#c9bca5" opacity="0.2" />
					<g color="#a3906a" opacity="0.7" transform="translate(14 30)">
						<LegendGlyphArt glyph={b.glyph} />
					</g>
				</g>
			))}
			<Cobweb at="translate(26 0)" />
			<Cobweb at="translate(374 0) scale(-1 1)" />
			<Cobweb at="translate(124 46) scale(0.5)" />
			<Fills list={DESK} />
			<Strokes list={DESK_LINES} />
			<g transform="translate(276 282)">
				<g className={styles.breathe}>
					<Fills list={SLEEPER} />
				</g>
			</g>
			<Fills list={HALL_MOTES} />
		</Frame>
	);
}
