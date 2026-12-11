import type { CSSProperties } from "react";

import { TitanCrest } from "../legends-glyphs";
import styles from "./taunts-scene.module.css";

/**
 * Drawing parts of the taunts scene (taunts-scene.tsx): the ember stage and
 * the mercs of the conga line. The stage is a 600 by 360 box; the wall,
 * curtains and floor run far past it so it fills any stage shape.
 */

const GOLD = "#e9c47a";
const EMBER = "#ef8a4e";
const CREAM = "#f6ead0";
const NIGHT = "#0b0a1a";
const SKIN = "#efcf9f";

const TEAM = {
	blu: { dark: "#3b5c75", main: "#5b87a6" },
	red: { dark: "#7e2a2a", main: "#b8413e" },
} as const;

/** Half the width of a merc's middle. */
const BUILD = { mid: 14, slim: 11, wide: 19 } as const;

type Hat =
	| "beanie"
	| "bowler"
	| "cap"
	| "chef"
	| "cowboy"
	| "fez"
	| "helmet"
	| "party"
	| "tophat";

export interface Look {
	build: keyof typeof BUILD;
	hat: Hat;
	id: string;
	team: keyof typeof TEAM;
}

/** Everybody who can join the line, in the order they turn up. */
export const LOOKS: readonly Look[] = [
	{ build: "mid", hat: "tophat", id: "tophat", team: "red" },
	{ build: "wide", hat: "beanie", id: "beanie", team: "blu" },
	{ build: "slim", hat: "cowboy", id: "cowboy", team: "red" },
	{ build: "mid", hat: "party", id: "party", team: "blu" },
	{ build: "wide", hat: "chef", id: "chef", team: "red" },
	{ build: "slim", hat: "fez", id: "fez", team: "blu" },
	{ build: "mid", hat: "cap", id: "cap", team: "red" },
	{ build: "wide", hat: "helmet", id: "helmet", team: "blu" },
	{ build: "slim", hat: "bowler", id: "bowler", team: "red" },
];

/** Lets a style object carry CSS custom properties. */
export function cssVars(vars: Record<string, string | number>): CSSProperties {
	const style: CSSProperties = {};
	Object.assign(style, vars);
	return style;
}

/** A hat, sitting on a head centred at (2, -96). */
function HatArt({ hat }: { hat: Hat }) {
	switch (hat) {
		case "tophat":
			return (
				<g fill="#1b1020">
					<rect height="21" rx="2" width="18" x="-7" y="-130" />
					<rect fill={GOLD} height="4" width="18" x="-7" y="-114" />
					<rect height="4" rx="2" width="28" x="-12" y="-110" />
				</g>
			);
		case "beanie":
			return (
				<g fill={GOLD}>
					<path d="M-10 -100 C-10 -118 14 -118 14 -100 Z" />
					<rect fill="#c99a4c" height="6" rx="3" width="26" x="-11" y="-104" />
					<circle cx="2" cy="-118" fill={CREAM} r="4" />
				</g>
			);
		case "cowboy":
			return (
				<g fill="#7a4a2a">
					<path d="M-8 -107 C-8 -124 -2 -122 2 -118 C6 -122 12 -124 12 -107 Z" />
					<path d="M-17 -106 Q2 -100 21 -106 Q22 -110 16 -110 H-12 Q-18 -110 -17 -106 Z" />
				</g>
			);
		case "party":
			return (
				<g>
					<path d="M-7 -106 L4 -134 L13 -106 Z" fill={GOLD} />
					<path d="M-3.5 -115 L10.1 -115 L8.5 -120 L-1.5 -120 Z" fill={EMBER} />
					<circle cx="4" cy="-135" fill={EMBER} r="3.5" />
				</g>
			);
		case "chef":
			return (
				<g fill={CREAM}>
					<rect height="12" rx="2" width="20" x="-8" y="-118" />
					<circle cx="-5" cy="-122" r="7" />
					<circle cx="4" cy="-126" r="8" />
					<circle cx="12" cy="-121" r="7" />
					<rect fill={EMBER} height="3" width="20" x="-8" y="-109" />
				</g>
			);
		case "fez":
			return (
				<g>
					<path d="M-6 -106 L-4 -122 L10 -122 L12 -106 Z" fill={EMBER} />
					<path
						d="M10 -121 Q16 -118 15 -110"
						fill="none"
						stroke={GOLD}
						strokeLinecap="round"
						strokeWidth="2"
					/>
				</g>
			);
		case "cap":
			return (
				<g fill={CREAM}>
					<path d="M-10 -102 C-10 -118 14 -118 14 -102 Z" />
					<path d="M12 -105 H24 Q27 -102 24 -100 H12 Z" />
				</g>
			);
		case "helmet":
			return (
				<g fill="#3e4a33">
					<path d="M-12 -98 C-12 -121 16 -121 16 -98 Z" />
					<rect fill="#2c3524" height="4" rx="2" width="30" x="-13" y="-100" />
				</g>
			);
		case "bowler":
			return (
				<g fill="#1b1020">
					<path d="M-8 -107 C-8 -124 12 -124 12 -107 Z" />
					<path d="M-13 -106 Q2 -110 17 -106 Q2 -102 -13 -106 Z" />
				</g>
			);
		default:
			return null;
	}
}

/**
 * One merc, feet at (0, 0), facing right toward the front of the line. Each
 * holds the shoulders of the one ahead; the leader waves instead.
 */
export function Merc({ lead, look }: { lead: boolean; look: Look }) {
	const c = TEAM[look.team];
	const hw = BUILD[look.build];
	const arm = lead
		? `M${hw - 3} -76 L${hw + 9} -96 L${hw + 11} -112`
		: `M${hw - 3} -74 L${hw + 14} -66 L44 -76`;
	const hand = lead ? { x: hw + 11, y: -116 } : { x: 44, y: -77 };
	return (
		<g>
			<ellipse cx="2" cy="1" fill="#120806" opacity="0.45" rx={hw + 9} ry="4" />
			<rect fill={c.dark} height="40" rx="3" width="9" x="-9" y="-42" />
			<rect fill="#1a0d0a" height="6" rx="3" width="14" x="-10" y="-6" />
			<g className={styles.kick}>
				<rect fill={c.main} height="40" rx="3" width="9" x="0" y="-42" />
				<rect fill="#1a0d0a" height="6" rx="3" width="15" x="0" y="-6" />
			</g>
			<path
				d={`M${-hw} -38 C${-hw} -62 ${-hw + 2} -84 0 -84 C${hw - 2} -84 ${hw} -62 ${hw} -38 Z`}
				fill={c.main}
			/>
			<rect fill={c.dark} height="6" width={hw * 2} x={-hw} y="-44" />
			<path
				d={arm}
				fill="none"
				stroke={c.main}
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="8"
			/>
			<circle cx={hand.x} cy={hand.y} fill={SKIN} r="5" />
			<circle cx="2" cy="-96" fill={SKIN} r="12" />
			<circle cx="8" cy="-97" fill={NIGHT} r="1.8" />
			<path
				d="M6 -90 q4 3 7 0"
				fill="none"
				stroke={NIGHT}
				strokeLinecap="round"
				strokeWidth="1.5"
			/>
			<HatArt hat={look.hat} />
		</g>
	);
}

/** The valance: straight on top, scalloped along the bottom. */
function valance(): string {
	let d = "M-700 -700 H1300 V30 H600";
	for (let x = 600; x > 0; x -= 50) {
		d += ` Q${x - 25} 58 ${x - 50} 30`;
	}
	return `${d} H-700 Z`;
}

const VALANCE = valance();
const TASSELS = Array.from({ length: 12 }, (_, i) => 25 + i * 50);
const BULBS = [44, 50, 55, 57, 55, 52, 55, 57, 55, 50, 44].map((y, i) => ({
	x: 40 + i * 52,
	y: y + 6,
}));
const FOOTLIGHTS = Array.from({ length: 10 }, (_, i) => 30 + i * 60);

/** One side curtain, drawn for the left; the right one is its mirror. */
function Curtain() {
	return (
		<g>
			<path d="M-700 -700 H52 C40 60 70 180 26 300 H-700 Z" fill="#7c2a1e" />
			<g fill="#5f1e16">
				<rect height="1000" width="10" x="8" y="-700" />
				<rect height="1000" width="12" x="-40" y="-700" />
				<rect height="1000" width="12" x="-100" y="-700" />
			</g>
		</g>
	);
}

/** The ember stage: wall, crest, spotlights, curtains, bulbs and floor. */
export function StageBackdrop() {
	return (
		<g>
			<defs>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id="tnt-wall"
					x1="0"
					x2="0"
					y1="-100"
					y2="290"
				>
					<stop offset="0" stopColor={NIGHT} />
					<stop offset="1" stopColor="#2c1214" />
				</linearGradient>
			</defs>
			<rect fill="url(#tnt-wall)" height="990" width="2000" x="-700" y="-700" />
			<ellipse cx="300" cy="230" fill={EMBER} opacity="0.1" rx="250" ry="110" />
			<g opacity="0.4" transform="translate(300 150) scale(0.8)">
				<TitanCrest />
			</g>

			<path
				className={styles.spot}
				d="M170 -10 L230 -10 L330 318 L70 318 Z"
				fill={CREAM}
				opacity="0.07"
			/>
			<path
				className={`${styles.spot} ${styles.spotLate}`}
				d="M370 -10 L430 -10 L530 318 L270 318 Z"
				fill={CREAM}
				opacity="0.07"
			/>

			{/* floor, planks, the pool of light and the pit */}
			<rect fill="#3d1d12" height="60" width="2000" x="-700" y="290" />
			<g fill="#2f150c">
				<rect height="2" width="2000" x="-700" y="300" />
				<rect height="2.5" width="2000" x="-700" y="312" />
				<rect height="3" width="2000" x="-700" y="327" />
			</g>
			<ellipse cx="300" cy="316" fill={EMBER} opacity="0.18" rx="236" ry="22" />
			<rect fill="#160a0a" height="700" width="2000" x="-700" y="340" />
			<rect fill="#4a2414" height="6" width="2000" x="-700" y="338" />
			{FOOTLIGHTS.map((x) => (
				<g key={x}>
					<ellipse cx={x} cy="344" fill={GOLD} opacity="0.14" rx="26" ry="9" />
					<path d={`M${x - 10} 344 A10 6 0 0 1 ${x + 10} 344 Z`} fill={GOLD} />
				</g>
			))}

			<Curtain />
			<g transform="translate(600 0) scale(-1 1)">
				<Curtain />
			</g>
			<path d={VALANCE} fill="#8a2f22" />
			<rect fill="#6e241a" height="10" width="2000" x="-700" y="14" />
			<g fill={GOLD}>
				{TASSELS.map((x) => (
					<circle cx={x} cy="47" key={x} r="3" />
				))}
			</g>

			<path
				d="M20 44 Q160 70 300 58 Q440 70 580 44"
				fill="none"
				stroke="#1a0d0a"
				strokeWidth="1.5"
			/>
			{BULBS.map((b, i) => (
				<circle
					className={styles.bulb}
					cx={b.x}
					cy={b.y}
					fill={i % 2 === 0 ? GOLD : EMBER}
					key={b.x}
					r="4.5"
					style={cssVars({ "--d": `${(i % 3) * -0.4}s` })}
				/>
			))}
		</g>
	);
}
