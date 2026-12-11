import type { CSSProperties } from "react";

import { TitanCrest } from "../legends-glyphs";
import styles from "./winter-scene.module.css";

/** A fixed-seed random stream, so server and browser draw the same night. */
function seeded(start: number) {
	let seed = start;
	return () => {
		seed = (seed * 16_807) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
}

const starRand = seeded(1201);
const STARS = Array.from({ length: 56 }, (_, id) => ({
	id,
	o: (0.3 + starRand() * 0.7).toFixed(2),
	r: (0.6 + starRand() * 1.3).toFixed(2),
	x: (starRand() * 800).toFixed(1),
	y: (starRand() * 290).toFixed(1),
}));

const flakeRand = seeded(1225);
const FLAKES = Array.from({ length: 72 }, (_, id) => ({
	delay: `${(-flakeRand() * 14).toFixed(2)}s`,
	drift: `${(flakeRand() * 36 - 18).toFixed(1)}px`,
	fall: `${(7 + flakeRand() * 7).toFixed(2)}s`,
	id,
	opacity: Number((0.55 + flakeRand() * 0.45).toFixed(2)),
	size: `${(2 + flakeRand() * 4).toFixed(1)}px`,
	sway: `${(2.5 + flakeRand() * 2.5).toFixed(2)}s`,
	x: `${(flakeRand() * 100).toFixed(2)}%`,
	y: `${(flakeRand() * 96).toFixed(1)}%`,
}));

/**
 * The snowfall: each flake is a full-height column that slides down by its
 * own height (transform only), with the flake swaying inside it. Positions
 * and timings come from the fixed list above.
 */
export function Snowfall() {
	return (
		<div aria-hidden="true" className={styles.snow}>
			{FLAKES.map((f) => (
				<span
					className={styles.fall}
					key={f.id}
					style={
						{
							"--y": f.y,
							animationDelay: f.delay,
							animationDuration: f.fall,
							left: f.x,
							width: f.size,
						} as CSSProperties
					}
				>
					<span
						className={styles.flake}
						style={
							{
								"--drift": f.drift,
								animationDuration: f.sway,
								opacity: f.opacity,
							} as CSSProperties
						}
					/>
				</span>
			))}
		</div>
	);
}

const PINES = [
	{ s: 1, x: 96, y: 352 },
	{ s: 1.3, x: 160, y: 356 },
	{ s: 0.9, x: 226, y: 348 },
	{ s: 0.9, x: 578, y: 348 },
	{ s: 1.25, x: 646, y: 356 },
	{ s: 1, x: 714, y: 352 },
];

const TOWER = "V170 h8 v-14 h12 v14 h12 v-14 h12 v14 h8 V340 Z";
const WALL =
	"M352 340 V236 h10 v-10 h12 v10 h12 v-10 h12 v10 h12 v-10 h12 v10 h12 v-10 h12 v10 h2 V340 Z";

/** Night over the titan fortress: towers, warm windows, pines and snow. */
export function WinterBackdrop() {
	return (
		<svg
			aria-hidden="true"
			className={styles.backdrop}
			focusable="false"
			preserveAspectRatio="xMidYMax slice"
			viewBox="0 0 800 500"
		>
			<defs>
				<linearGradient id="winter-sky" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#0b0a1a" />
					<stop offset="0.4" stopColor="#1a1430" />
					<stop offset="0.68" stopColor="#23385e" />
					<stop offset="0.8" stopColor="#4a6f9a" />
				</linearGradient>
			</defs>
			<rect fill="url(#winter-sky)" height="500" width="800" />
			<g fill="#f4ead2">
				{STARS.map((s) => (
					<circle cx={s.x} cy={s.y} key={s.id} opacity={s.o} r={s.r} />
				))}
			</g>
			<circle cx="664" cy="86" fill="#f6ead0" r="28" />
			<circle cx="654" cy="80" fill="#e3d5b6" r="5" />
			<circle cx="672" cy="96" fill="#e3d5b6" r="3.5" />
			<path
				d="M0 330 C120 300 220 310 320 322 C420 296 560 296 660 318 C720 306 760 304 800 312 V500 H0 Z"
				fill="#7f9cc0"
			/>
			<g fill="#262b48">
				<path d={`M300 340 ${TOWER}`} />
				<path d={`M448 340 ${TOWER}`} />
			</g>
			<path d={WALL} fill="#1e2340" />
			<g fill="#eef4fb">
				<rect height="6" rx="3" width="52" x="300" y="166" />
				<rect height="6" rx="3" width="52" x="448" y="166" />
				<rect height="4" rx="2" width="12" x="308" y="153" />
				<rect height="4" rx="2" width="12" x="332" y="153" />
				<rect height="4" rx="2" width="12" x="456" y="153" />
				<rect height="4" rx="2" width="12" x="480" y="153" />
				<rect height="4" rx="2" width="96" x="352" y="234" />
			</g>
			<g fill="#f7c46b">
				<rect height="18" rx="5" width="10" x="321" y="196" />
				<rect height="18" rx="5" width="10" x="321" y="250" />
				<rect height="18" rx="5" width="10" x="469" y="196" />
				<rect height="18" rx="5" width="10" x="469" y="250" />
				<path d="M384 340 V302 A16 16 0 0 1 416 302 V340 Z" />
			</g>
			<g transform="translate(400 266) scale(0.3)">
				<TitanCrest />
			</g>
			<path
				d="M0 350 C200 336 330 346 400 344 C500 342 640 334 800 348 V500 H0 Z"
				fill="#dce8f4"
			/>
			<ellipse cx="400" cy="352" fill="#f7c46b" opacity="0.3" rx="90" ry="9" />
			<path d="M0 420 C240 404 520 412 800 404 V500 H0 Z" fill="#c2d4e8" />
			{PINES.map((p) => (
				<g key={p.x} transform={`translate(${p.x} ${p.y}) scale(${p.s})`}>
					<rect fill="#3a2a1c" height="10" width="6" x="-3" y="-6" />
					<path d="M0 -70 L22 -26 H-22 Z M0 -50 L28 -6 H-28 Z" fill="#1d3a3c" />
					<path d="M0 -70 L8 -54 H-8 Z M0 -48 L10 -32 H-10 Z" fill="#e6eef7" />
				</g>
			))}
		</svg>
	);
}

/** A rolled contract; a red wax seal with a tick lands on it when done. */
export function ScrollIcon({ done }: { done: boolean }) {
	return (
		<svg
			aria-hidden="true"
			className={styles.scrollIcon}
			focusable="false"
			viewBox="0 0 40 40"
		>
			<rect fill="#f6ead0" height="22" width="22" x="9" y="9" />
			<rect fill="#d8c69f" height="5" rx="2.5" width="26" x="7" y="6" />
			<rect fill="#d8c69f" height="5" rx="2.5" width="26" x="7" y="29" />
			<g fill="#c9b48a">
				<rect height="2" rx="1" width="14" x="13" y="14" />
				<rect height="2" rx="1" width="14" x="13" y="18" />
				<rect height="2" rx="1" width="9" x="13" y="22" />
			</g>
			<g className={styles.seal} data-on={done ? "" : undefined}>
				<circle cx="28" cy="27" fill="#b8413e" r="7.5" />
				<path
					d="M24.5 27 L27 29.5 L31.5 24.5"
					fill="none"
					stroke="#f6ead0"
					strokeLinecap="round"
					strokeLinejoin="round"
					strokeWidth="2"
				/>
			</g>
		</svg>
	);
}

/** Santa Hat 2026, drawn about the middle of its brim. */
function SantaHat() {
	return (
		<g>
			<path
				d="M-26 -8 C-24 -30 -10 -50 8 -54 C22 -57 34 -50 40 -34 L33 -31 C29 -41 21 -45 14 -41 C8 -35 14 -20 22 -8 Z"
				fill="#c8372f"
			/>
			<path
				d="M6 -8 C0 -22 2 -38 12 -46 C8 -34 10 -20 20 -8 Z"
				fill="#9c2a25"
			/>
			<rect fill="#f6ead0" height="16" rx="8" width="60" x="-30" y="-14" />
			<rect fill="#ddd0b4" height="6" rx="3" width="56" x="-28" y="-5" />
			<g fill="#3f7a4a">
				<ellipse
					cx="-17"
					cy="-11"
					rx="5"
					ry="2.5"
					transform="rotate(-25 -17 -11)"
				/>
				<ellipse
					cx="-9"
					cy="-11"
					rx="5"
					ry="2.5"
					transform="rotate(25 -9 -11)"
				/>
			</g>
			<circle cx="-13" cy="-9" fill="#d23a33" r="2.2" />
			<circle cx="37" cy="-30" fill="#f6ead0" r="8" />
			<circle cx="39" cy="-27" fill="#e5d8bd" r="4" />
		</g>
	);
}

/** The bareheaded merc who would very much like that hat. */
function LittleMerc() {
	return (
		<g transform="translate(12 0)">
			<g fill="#2a2a40">
				<rect height="28" width="10" x="68" y="174" />
				<rect height="28" width="10" x="82" y="174" />
			</g>
			<g fill="#1b1520">
				<rect height="8" rx="3" width="15" x="64" y="198" />
				<rect height="8" rx="3" width="15" x="81" y="198" />
			</g>
			<g fill="#4a7494">
				<path d="M64 150 C56 158 54 168 56 176 L62 176 C62 168 64 160 68 154 Z" />
				<path d="M96 150 C104 158 106 168 104 176 L98 176 C98 168 96 160 92 154 Z" />
			</g>
			<path
				d="M62 180 C60 160 64 146 80 144 C96 146 100 160 98 180 Z"
				fill="#5b87a6"
			/>
			<g fill="#f6ead0">
				<circle cx="59" cy="178" r="4" />
				<circle cx="101" cy="178" r="4" />
			</g>
			<g fill="#e9c47a">
				<circle cx="80" cy="158" r="1.8" />
				<circle cx="80" cy="168" r="1.8" />
			</g>
			<rect fill="#b8413e" height="8" rx="4" width="30" x="65" y="139" />
			<path d="M86 145 H92 L95 165 H89 Z" fill="#9c3533" />
			<circle cx="80" cy="128" fill="#e2b48a" r="13" />
			<path
				d="M67 125 C67 113 93 113 93 125 C87 119 73 119 67 125 Z"
				fill="#3a2618"
			/>
			<g fill="#1b1520">
				<rect height="1.8" rx="0.9" width="5" x="72" y="129" />
				<rect height="1.8" rx="0.9" width="5" x="83" y="129" />
				<rect height="1.4" rx="0.7" width="6" x="77" y="135" />
			</g>
		</g>
	);
}

/**
 * The display: the merc on the left, the hat on its stand on the right with
 * the plaque. When `crowned`, the hat hops off the stand onto the merc.
 */
export function HatDisplay({ crowned }: { crowned: boolean }) {
	return (
		<svg
			className={styles.display}
			focusable="false"
			preserveAspectRatio="xMidYMax meet"
			role="img"
			viewBox="0 0 320 220"
		>
			<title>
				{crowned
					? "Santa Hat 2026 on the merc's head, next to its empty stand. The plaque says: Earned, never sold."
					: "Santa Hat 2026 on a display stand. The plaque says: Earned, never sold."}
			</title>
			<ellipse cx="160" cy="212" fill="#c2d4e8" rx="156" ry="9" />
			<ellipse cx="160" cy="206" fill="#eef4fb" rx="150" ry="9" />
			<LittleMerc />
			<ellipse cx="226" cy="143" fill="#8f2430" rx="30" ry="4.5" />
			<rect fill="#e9c47a" height="7" rx="3" width="68" x="192" y="143" />
			<path d="M200 150 H252 L247 200 H205 Z" fill="#4a3220" />
			<rect fill="#5e4029" height="50" width="6" x="207" y="150" />
			<rect fill="#e9c47a" height="26" rx="3" width="44" x="204" y="160" />
			<rect fill="#f3d590" height="22" rx="2" width="40" x="206" y="162" />
			<text className={styles.plaque} textAnchor="middle" x="226" y="171">
				<tspan x="226">Earned,</tspan>
				<tspan dy="8.5" x="226">
					never sold
				</tspan>
			</text>
			<rect fill="#2e1f14" height="9" rx="3" width="72" x="190" y="199" />
			<g className={styles.hat} data-crowned={crowned ? "" : undefined}>
				<SantaHat />
			</g>
		</svg>
	);
}
