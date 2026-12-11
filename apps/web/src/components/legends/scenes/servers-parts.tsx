import type { CSSProperties } from "react";

import styles from "./servers-scene.module.css";

/**
 * Drawing parts of the servers scene (servers-scene.tsx): the night map, the
 * server towers and you at your desk. All in an 800 by 500 box; the sky and
 * the ground run far past it so the scene still fills tall and wide stages.
 */

const GOLD = "#e9c47a";
const TEAL = "#3fb8ad";
const TEAL_LIGHT = "#7fe3d6";

/** A server tower on the map. Named for its spot, never for a real place. */
export interface Tower {
	id: string;
	/** Size: smaller is farther away. */
	s: number;
	/** Where its foot stands. */
	x: number;
	y: number;
}

export const TOWERS: readonly Tower[] = [
	{ id: "hill", s: 0.9, x: 300, y: 342 },
	{ id: "harbour", s: 0.66, x: 440, y: 283 },
	{ id: "ridge", s: 0.76, x: 590, y: 298 },
	{ id: "far", s: 0.54, x: 716, y: 238 },
];

/** The router on your desk: every pulse leaves from and lands here. */
export const ROUTER = { x: 223.5, y: 404 } as const;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The top of a tower's flag pole, where its pulses land and leave. */
export function tipOf(t: Tower): { x: number; y: number } {
	return { x: t.x, y: round1(t.y - 170 * t.s) };
}

/** Lets a style object carry CSS custom properties. */
export function cssVars(vars: Record<string, string | number>): CSSProperties {
	const style: CSSProperties = {};
	Object.assign(style, vars);
	return style;
}

/** Stars from a fixed seed, so server and browser draw the same sky. */
function stars(count: number) {
	let seed = 311;
	const rand = () => {
		seed = (seed * 16_807) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	return Array.from({ length: count }, () => ({
		o: round1(0.25 + rand() * 0.75),
		r: round1(0.6 + rand() * 1.3),
		x: round1(-400 + rand() * 1600),
		y: round1(-380 + rand() * 600),
	}));
}

const STARS = stars(80);

/** Pines on the middle hills: foot x, foot y. */
const PINES: readonly (readonly [number, number])[] = [
	[-150, 300],
	[-60, 298],
	[30, 296],
	[90, 292],
	[170, 284],
	[236, 282],
	[356, 284],
	[520, 294],
	[652, 290],
	[680, 289],
	[792, 290],
	[880, 300],
	[1000, 306],
];

/** Server slots in a rack, top to bottom (y of each slot). */
const SLOTS = [-114, -94, -74, -54, -34] as const;

/** A fixed, scattered blink delay for each light. */
function blink(tower: number, slot: number, light: number): string {
	return `${(((tower * 7 + slot * 3 + light * 5) % 11) * 0.21).toFixed(2)}s`;
}

/** Sky, moon, hills, a lake and the near ground. */
export function ServersBackdrop() {
	return (
		<g>
			<defs>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id="srv-sky"
					x1="0"
					x2="0"
					y1="-420"
					y2="300"
				>
					<stop offset="0" stopColor="#02060d" />
					<stop offset="0.55" stopColor="#061529" />
					<stop offset="0.88" stopColor="#0c3242" />
					<stop offset="1" stopColor="#12505c" />
				</linearGradient>
			</defs>
			<rect fill="url(#srv-sky)" height="1100" width="2400" x="-800" y="-800" />
			<g fill="#f6ead0">
				{STARS.map((s) => (
					<circle
						cx={s.x}
						cy={s.y}
						key={`${s.x}-${s.y}`}
						opacity={s.o}
						r={s.r}
					/>
				))}
			</g>
			<circle cx="652" cy="80" fill="#f6ead0" opacity="0.06" r="44" />
			<circle cx="652" cy="80" fill="#f6ead0" r="24" />
			<circle cx="660" cy="74" fill="#e4d7bb" r="5" />
			<circle cx="645" cy="90" fill="#e4d7bb" r="3.5" />

			{/* far ridge, the far tower stands on its shoulder */}
			<path
				d="M-800 252 L-560 232 L-300 250 L-80 228 L60 246 L170 222 L300 244 L410 226 L520 248 L640 230 L716 238 L790 222 L900 246 L1100 228 L1600 248 V700 H-800 Z"
				fill="#0a2535"
			/>
			{/* middle hills */}
			<path
				d="M-800 304 C-500 288 -260 306 -40 298 C80 294 180 274 300 282 C380 287 420 278 470 286 C530 296 560 300 600 296 C680 288 760 284 860 296 C1040 312 1300 296 1600 306 V900 H-800 Z"
				fill="#08202e"
			/>
			<g fill="#061826">
				{PINES.map(([x, y], i) => {
					const h = 18 + (i % 3) * 5;
					return (
						<path
							d={`M${x - 7} ${y} L${x} ${y - h} L${x + 7} ${y} Z`}
							key={x}
						/>
					);
				})}
			</g>
			{/* the harbour lake, with the moon in it */}
			<path
				d="M400 314 C420 302 540 300 566 312 C548 322 424 324 400 314 Z"
				fill="#0f3d4b"
			/>
			<rect
				fill="#f6ead0"
				height="2"
				opacity="0.3"
				rx="1"
				width="26"
				x="500"
				y="308"
			/>
			<rect
				fill="#f6ead0"
				height="2"
				opacity="0.18"
				rx="1"
				width="14"
				x="508"
				y="314"
			/>
			{/* near ground and the road out */}
			<path
				d="M-800 352 C-400 340 0 356 200 346 C300 340 360 338 420 342 C560 352 700 340 820 346 C1100 356 1400 342 1600 350 V1400 H-800 Z"
				fill="#071521"
			/>
			<path
				d="M330 560 L440 560 C436 470 414 400 394 348 L386 348 C380 400 360 470 330 560 Z"
				fill="#0b2131"
			/>
		</g>
	);
}

/**
 * One server tower: a rack with blinking lights, a titan flag on top and,
 * beside it, the bar that fills by how fast it answered.
 */
export function TowerArt({
	delay,
	fill,
	index,
	ping,
	run,
	tower: t,
	winner,
}: {
	/** Seconds after the ping when its answer gets home. */
	delay: number;
	/** 0 to 1: how full its bar ends up. */
	fill: number;
	index: number;
	/** Remounts the bar so it fills again on every ping. */
	ping: number;
	/** Animate the bar (off before the first ping and with reduced motion). */
	run: boolean;
	tower: Tower;
	winner: boolean;
}) {
	return (
		<g transform={`translate(${t.x} ${t.y}) scale(${t.s})`}>
			<ellipse cx="6" cy="0" fill="#03090f" opacity="0.7" rx="46" ry="6" />
			<path d="M-28 0 L-24 -10 H24 L28 0 Z" fill="#0d2536" />
			<rect fill="#123047" height="112" rx="5" width="46" x="-23" y="-120" />
			<rect fill="#1c4a63" height="112" rx="4" width="7" x="16" y="-120" />
			<rect fill="#1b4560" height="10" rx="3" width="54" x="-27" y="-128" />
			{SLOTS.map((y, slot) => (
				<g key={y}>
					<rect fill="#08182a" height="14" rx="2" width="30" x="-17" y={y} />
					<rect fill="#163a52" height="2" width="12" x="-13" y={y + 6} />
					<circle
						className={styles.light}
						cx="3"
						cy={y + 7}
						fill={TEAL_LIGHT}
						r="2.4"
						style={cssVars({ "--d": blink(index, slot, 0) })}
					/>
					<circle
						className={styles.light}
						cx="9"
						cy={y + 7}
						fill={slot === 2 ? GOLD : TEAL_LIGHT}
						r="2.4"
						style={cssVars({ "--d": blink(index, slot, 1) })}
					/>
				</g>
			))}
			<rect
				fill="#8fb0c0"
				height="44"
				rx="1.25"
				width="2.5"
				x="-1.25"
				y="-170"
			/>
			<circle cx="0" cy="-170" fill={TEAL_LIGHT} r="3.2" />
			<g className={styles.flag}>
				<path d="M1.5 -168 H30 L22 -159 L30 -150 H1.5 Z" fill={GOLD} />
				<path
					d="M8 -154 L9.5 -164 L13.5 -158.5 L17.5 -164 L19 -154 Z"
					fill="#0b0a1a"
				/>
			</g>
			<rect fill="#06121d" height="100" rx="5" width="11" x="34" y="-110" />
			<rect
				className={styles.barFill}
				data-run={run ? "" : undefined}
				fill={winner ? GOLD : TEAL}
				height="100"
				key={ping}
				rx="5"
				style={cssVars({ "--delay": `${delay}s`, "--fill": fill })}
				width="11"
				x="34"
				y="-110"
			/>
		</g>
	);
}

/** You, at your desk, with a laptop, a mug and the router. */
export function YouAtDesk({ cheering }: { cheering: boolean }) {
	return (
		<g>
			<rect fill="#0b1d2b" height="64" rx="12" width="60" x="90" y="380" />
			<path
				d="M96 442 C96 406 104 390 120 390 C136 390 144 406 144 442 Z"
				fill="#1a3a4f"
			/>
			<circle cx="120" cy="372" fill="#efcf9f" r="15" />
			<path d="M120 357 A15 15 0 0 1 120 387 Z" fill={TEAL} opacity="0.3" />
			<circle cx="125" cy="373" fill="#0b0a1a" r="1.7" />
			<circle cx="132" cy="373" fill="#0b0a1a" r="1.7" />
			<path
				d={cheering ? "M123 379 Q128 385 133 379" : "M124 381 H131"}
				fill="none"
				stroke="#0b0a1a"
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			<path d="M104 368 C104 346 136 346 136 368 Z" fill="#ef8a4e" />
			<rect fill="#c9693a" height="6" rx="3" width="36" x="102" y="363" />
			<circle cx="120" cy="347" fill="#f6ead0" r="4.5" />
			{cheering ? (
				<g>
					<path
						d="M140 402 L164 384 L180 358"
						fill="none"
						stroke="#1a3a4f"
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth="10"
					/>
					<circle cx="182" cy="352" fill="#efcf9f" r="6.5" />
				</g>
			) : null}

			{/* the desk runs off the bottom of the frame */}
			<rect fill="#12293a" height="600" width="220" x="46" y="446" />
			<rect fill="#1f4357" height="12" rx="4" width="236" x="38" y="438" />
			{/* laptop, lid toward us, crown on the lid */}
			<path d="M96 440 L102 408 L154 408 L160 440 Z" fill="#2a5167" />
			<path
				d="M121 428 L122.5 418 L126.5 423 L130.5 418 L132 428 Z"
				fill={GOLD}
			/>
			<rect fill="#3d6b80" height="4" rx="2" width="76" x="90" y="436" />
			{/* mug */}
			<rect fill={GOLD} height="20" rx="3" width="16" x="58" y="418" />
			<path
				d="M74 422 h4 a4 4 0 0 1 0 8 h-4"
				fill="none"
				stroke={GOLD}
				strokeWidth="3"
			/>
			{/* router */}
			<rect fill="#8fb0c0" height="20" rx="1.5" width="3" x="200" y="408" />
			<rect fill="#8fb0c0" height="24" rx="1.5" width="3" x="222" y="404" />
			<rect fill="#1b4560" height="14" rx="4" width="40" x="194" y="424" />
			{[202, 210, 218].map((x, i) => (
				<circle
					className={styles.light}
					cx={x}
					cy="431"
					fill={TEAL_LIGHT}
					key={x}
					r="1.8"
					style={cssVars({ "--d": `${i * 0.3}s` })}
				/>
			))}
		</g>
	);
}

/**
 * The gold tag over the winner, with a cursor pressing Join. It grows on
 * small stages (`.tagSize`, scaled around the tower's tip) and leans left
 * over the far tower so it stays inside the frame.
 */
export function BestTag({ tower }: { tower: Tower }) {
	const tip = tipOf(tower);
	const shift = tower.x > 650 ? -56 : 0;
	return (
		<g transform={`translate(${tip.x} ${tip.y - 12})`}>
			<g className={styles.tagSize}>
				<g className={styles.tagPop}>
					<path d="M-6 -4 H6 L0 4 Z" fill={GOLD} />
					<g transform={`translate(${shift} 0)`}>
						<rect fill={GOLD} height="22" rx="11" width="96" x="-72" y="-25" />
						<text
							className={styles.label}
							fill="#0b0a1a"
							fontSize="11"
							textAnchor="middle"
							x="-24"
							y="-10"
						>
							Best for you
						</text>
						<g className={styles.joinPill}>
							<rect fill={TEAL} height="22" rx="11" width="44" x="28" y="-25" />
							<text
								className={styles.label}
								fill="#0b0a1a"
								fontSize="11"
								textAnchor="middle"
								x="50"
								y="-10"
							>
								Join
							</text>
						</g>
						<path
							className={styles.cursor}
							d="M55 -12 L55 4 L59 0 L62 7 L65 6 L62 -1 L68 -1 Z"
							fill="#f6ead0"
						/>
					</g>
				</g>
			</g>
		</g>
	);
}
