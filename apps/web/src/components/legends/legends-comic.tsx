"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import styles from "./legends-comic.module.css";
import type { Fill, Stroke } from "./legends-comic-panels";
import {
	box,
	C,
	Cobweb,
	circ,
	Dust,
	Fills,
	Frame,
	LightsOut,
	Merc,
	oval,
	rack,
	runner,
	Strokes,
	scatter,
} from "./legends-comic-panels";

/* 3. The cracked monitor that kept the leaderboard on. */

const DESK_GLOW: readonly Fill[] = [
	[box(0, 0, 400, 400), "#100c20"],
	[circ(244, 180, 200), C.gold, 0.05],
	[circ(244, 180, 150), C.gold, 0.06],
	[circ(244, 180, 108), C.gold, 0.08],
	[box(0, 300, 400, 100), "#2a1d28"],
	[box(0, 296, 400, 10), "#4a3038"],
];

const ROWS = [0, 1, 2, 3, 4].map((i): Fill => {
	const y = 136 + i * 21;
	const bars = box(118, y, 14, 12) + box(138, y, 92 - i * 8, 12);
	const row = bars + box(252, y, 30, 12);
	return i === 0 ? [row, C.gold, 0.95] : [row, C.cream, 0.55 - i * 0.08];
});

const MONITOR: readonly Fill[] = [
	["M176 270h48l10 26h-68z", "#2e2840"],
	[box(86, 88, 228, 184), "#2e2840"],
	[box(86, 88, 228, 12), "#3a3352"],
	[box(106, 106, 188, 144), "#2a2414"],
	[box(118, 116, 164, 10), C.gold, 0.9],
	...ROWS,
	["M233 148V138l4 4 5 -6 5 6 4 -4V148Z", C.ember],
];

const CRACK: readonly Stroke[] = [
	["M282 106L262 138L274 150L240 190L250 204L222 250", C.night, 3],
	["M262 138L240 128M250 204L272 222", C.night, 2],
];

/** Gerald again, sitting up, lit from the screen. */
const GERALD: readonly Fill[] = [
	[oval(0, -20, 17, 21), C.rat],
	[circ(8, -46, 12), C.rat],
	[oval(20, -44, 8, 6), C.rat],
	[circ(2, -58, 7), C.rat],
	[oval(7, -18, 9, 16), C.gold, 0.22],
	[circ(2, -58, 4), C.tail],
	[circ(27, -44, 2.5), C.tail],
	[circ(13, -49, 2), C.ink],
	[oval(12, -24, 5, 3), "#9a8fa6"],
];

const SCREEN_MOTES = scatter(14, 29, [130, 50, 250, 230]);

function Scores() {
	return (
		<Frame view="square">
			<Fills list={DESK_GLOW} />
			<g transform="translate(44 0)">
				<Fills list={MONITOR} />
				<Strokes list={CRACK} />
				<Cobweb at="translate(86 88) scale(0.6)" />
			</g>
			<g transform="translate(62 296)">
				<Strokes list={[["M14 -2C30 0 40 -4 46 2", C.tail, 3]]} />
				<Fills list={GERALD} />
			</g>
			<Fills list={SCREEN_MOTES} />
		</Frame>
	);
}

/* 4. One winter night, the cable goes back in. */

const ROOM: readonly Fill[] = [
	[box(0, 0, 800, 400), C.violet],
	[box(0, 320, 800, 80), C.floor],
	[box(408, 40, 104, 92), "#2e2648"],
	[box(416, 48, 88, 76), "#0e1430"],
	...scatter(12, 5, [416, 48, 88, 66]),
	["M416 124Q440 112 460 120Q484 110 504 118V124Z", C.cream, 0.85],
	[box(458, 48, 4, 76) + box(416, 84, 88, 4), "#2e2648"],
	...[30, 120, 620, 710].flatMap((x) => rack(x, true)),
	[box(362, 248, 26, 36), "#3a3352"],
	[box(369, 261, 3, 10) + box(377, 261, 3, 10), C.ink],
	["M514 256L372 212L372 320L514 268Z", C.cream, 0.13],
];

const CORD = "M346 270C330 300 320 334 280 338C220 342 160 336 120 320";

const HANDHELD: readonly Fill[] = [
	[box(344, 260, 18, 12), C.ink],
	[box(514, 257, 20, 10), "#6b6480"],
	[box(512, 257, 4, 10), C.cream],
];

const SPARK: readonly Fill[] = [
	["M0 -18L4 -5L17 -8L7 2L14 14L1 7L-8 17L-5 3L-18 -2L-5 -5Z", C.gold],
	[circ(0, 0, 5), C.cream],
];

const SPARK_BITS = "M8 -10L22 -24M10 6L28 12M-4 -12L-6 -30M-6 8L-20 22";

function Cable() {
	return (
		<Frame view="wide">
			<Fills list={ROOM} />
			<Cobweb at="translate(30 70) scale(0.5)" />
			<Cobweb at="translate(790 70) scale(-0.5 0.5)" />
			<Strokes list={[[CORD, C.ink, 6]]} />
			<Merc hat="beanie" pose="kneel" s={1.5} team="blu" x={290} y={338} />
			<Merc flat flip hat="cap" s={1.5} team="red" x={562} y={338} />
			<Fills list={HANDHELD} />
			<g transform="translate(364 266)">
				<g className={styles.spark}>
					<Fills list={SPARK} />
				</g>
				<g className={styles.spark} style={{ animationDelay: "-0.35s" }}>
					<Strokes list={[[SPARK_BITS, C.ember, 3]]} />
				</g>
			</g>
		</Frame>
	);
}

/* 5. The gate bursts open and the legends charge in. */

const MERLONS = Array.from({ length: 12 }, (_, k) =>
	box(k * 70, 12, 40, 22)
).join("");

/** Brick courses, every other one shifted by half a brick. */
const MORTAR = Array.from({ length: 108 }, (_, k) => {
	const [row, col] = [Math.floor(k / 12), k % 12];
	const y = 60 + row * 30;
	return `${col === 0 ? `M0 ${y}H800` : ""}M${(row % 2) * 35 + col * 70} ${y}v30`;
}).join("");

const WALL: readonly Fill[] = [
	[box(0, 0, 800, 400), C.night],
	[box(0, 30, 800, 300) + MERLONS, C.stone],
];

const RAYS: readonly Stroke[] = [
	[MORTAR, "#221a37", 3],
	["M400 230L120 40M400 230L40 200M400 230L250 10", C.cream, 3, 0.18],
	["M400 230L740 60M400 230L780 230M400 230L560 10", C.cream, 3, 0.18],
];

const GATE: readonly Fill[] = [
	[box(0, 330, 800, 70), "#1d1530"],
	["M286 330V160A114 114 0 0 1 514 160V330Z", "#3a2f55"],
	["M300 330V160A100 100 0 0 1 500 160V330Z", C.ember],
	["M318 330V170A82 82 0 0 1 482 170V330Z", "#f7c46b"],
	["M344 330V190A56 56 0 0 1 456 190V330Z", "#fff4d6"],
	["M300 330H500L660 400H140Z", C.gold, 0.3],
	["M300 160L222 112V372L300 330ZM500 160L578 112V372L500 330Z", C.wood],
];

const PLANKS = "M248 128V364M274 144V352M526 144V352M552 128V364";

/** Iron bands on the doors, then the splinters in the air. */
const BANDS: readonly Fill[] = [
	["M222 150L300 186V198L222 164ZM222 320L300 300V312L222 334Z", "#1d1726"],
	["M578 150L500 186V198L578 164ZM578 320L500 300V312L578 334Z", "#1d1726"],
	["M372 118l11 4l-1.5 4l-11 -4ZM336 150l7 9l-3 2.5l-7 -9Z", "#6b4a2e"],
	["M300 96l11 3l-1 4l-11 -3Z", "#6b4a2e"],
	["M430 100l10 -6l2 3.5l-10 6ZM470 138l6 -10l3.5 2l-6 10Z", C.gold],
	["M498 88l9 8l-2.5 3l-9 -8Z", C.gold],
];

/** The charge, from the far side of the gate to right in your face. */
const CHARGE = [
	runner(352, 322, 0.62, "red", "tophat", "bd"),
	runner(398, 326, 0.66, "blu", "helmet", "df"),
	runner(448, 322, 0.6, "blu", "cap", "bdf"),
	runner(262, 352, 1.05, "blu", "beanie", "bf"),
	runner(566, 356, 1.1, "red", "cap", "b"),
	runner(150, 392, 1.45, "red", "beanie", "f"),
	runner(684, 394, 1.5, "blu", "tophat"),
	runner(440, 396, 1.7, "red", "helmet", "b"),
];

const DUST_CLOUDS: readonly Fill[] = [
	[oval(200, 390, 90, 12), C.cream, 0.14],
	[oval(620, 388, 110, 12), C.cream, 0.14],
];

function Gate() {
	return (
		<Frame view="wide">
			<Fills list={WALL} />
			<Strokes list={RAYS} />
			<Fills list={GATE} />
			<Strokes list={[[PLANKS, "#38221f", 3]]} />
			<Fills list={BANDS} />
			{CHARGE.map((m) => (
				<Merc key={`${m.x}-${m.y}`} {...m} />
			))}
			<Fills list={DUST_CLOUDS} />
		</Frame>
	);
}

/* 6. Meanwhile, at the back of the crowd. */

const YARD: readonly Fill[] = [
	[box(0, 0, 400, 400), C.violet],
	[box(0, 56, 400, 180), C.stone],
	["M146 236V150A54 54 0 0 1 254 150V236Z", "#3a2f55"],
	["M160 236V150A40 40 0 0 1 240 150V236Z", "#ffe7ad"],
	[box(0, 236, 400, 164), "#1d1530"],
	["M160 236H240L330 400H70Z", C.gold, 0.16],
];

const FAR = [
	runner(196, 250, 0.4, "red", "cap", "d"),
	runner(132, 262, 0.5, "red", "helmet", "bd"),
	runner(168, 256, 0.45, "blu", "tophat", "d"),
	runner(228, 258, 0.48, "blu", "cap", "bdf"),
	runner(272, 264, 0.52, "red", "beanie", "df"),
];

function Hats() {
	return (
		<Frame view="square">
			<Fills list={YARD} />
			{FAR.map((m) => (
				<Merc key={`${m.x}-${m.y}`} {...m} />
			))}
			<Merc s={1.9} team="blu" x={118} y={404} />
			<Merc flat flip hat="stack" s={1.9} team="red" x={292} y={404} />
		</Frame>
	);
}

/* The words. Positions are percent of the drawing. */

type Bubble = readonly [
	text: string,
	who: string,
	left: number,
	top: number,
	widest: number,
	tail: number,
	tone?: "shout" | "small",
];

interface Panel {
	art: () => ReactNode;
	bubbles: readonly Bubble[];
	caption: string;
	scene: string;
	/** A sound effect, placed by its right and top edges. */
	sfx?: { at: readonly [number, number]; text: string; tilt: number };
	wide: boolean;
}

const PANELS: readonly Panel[] = [
	{
		art: LightsOut,
		bubbles: [
			["Last one out gets the lights.", "The last merc", 44, 16, 36, 80],
		],
		caption: "Years ago. The titan server room, after the last round.",
		scene:
			"A dark server room. The racks nearest the switch have already gone dark. A RED merc in a helmet reaches up and pulls the big main switch down. The clock on the wall says twelve past three.",
		sfx: { at: [4, 6], text: "Clunk", tilt: -8 },
		wide: true,
	},
	{
		art: Dust,
		bubbles: [["Five more years.", "Gerald the rat", 26, 46, 40, 80, "small"]],
		caption: "Then the old site closed. The dust moved in. So did Gerald.",
		scene:
			"Years later. Faded RED and BLU banners hang in a dusty hall, cobwebs in every corner. On the desk below, a rat called Gerald sleeps curled up on an old keyboard.",
		wide: false,
	},
	{
		art: Scores,
		bubbles: [
			["Still first. Still insufferable.", "Gerald", 3, 34, 32, 50, "small"],
		],
		caption: "The leaderboard never went dark. It had nothing better to do.",
		scene:
			"A cracked monitor on a dusty desk still glows with the leaderboard, the top row in gold with a little crown beside it. Gerald sits next to it, reading.",
		wide: false,
	},
	{
		art: Cable,
		bubbles: [
			["Is it... on?", "A BLU merc", 14, 24, 28, 75],
			["It's on.", "A RED merc", 60, 20, 22, 40],
		],
		caption: "Then, one winter night, somebody found the cable.",
		scene:
			"The server room on a snowy night, cobwebs on the racks. A BLU merc in a beanie kneels and pushes the plug back into the wall. Sparks fly. A RED merc in a cap holds a flashlight on him, and every rack lights up again.",
		sfx: { at: [40, 52], text: "Zzap", tilt: 6 },
		wide: true,
	},
	{
		art: Gate,
		bubbles: [
			["Banners up!", "The merc at the front", 58, 18, 24, 15, "shout"],
		],
		caption: "Word got around.",
		scene:
			"The fortress gate bursts open in a blaze of golden light. Splinters fly as a crowd of RED and BLU mercs charges through, banners raised.",
		sfx: { at: [62, 20], text: "Wham!", tilt: -10 },
		wide: true,
	},
	{
		art: Hats,
		bubbles: [
			["Did anyone bring the hats?", "A BLU merc with no hat", 6, 22, 46, 50],
			["No.", "A RED merc wearing four hats", 54, 38, 16, 60],
		],
		caption: "Meanwhile, at the back.",
		scene:
			"At the back of the crowd stand two mercs: a BLU merc with no hat at all, and a RED merc wearing four hats stacked on top of each other.",
		wide: false,
	},
];

function ComicPanel({ panel }: { panel: Panel }) {
	const Art = panel.art;
	const { sfx } = panel;
	return (
		<figure className={styles.panel}>
			<figcaption className={styles.caption}>{panel.caption}</figcaption>
			<div className={styles.stage}>
				<Art />
				<p className={styles.hidden}>{panel.scene}</p>
				{panel.bubbles.map(([text, who, left, top, widest, tail, tone]) => (
					<p
						className={styles.bubble}
						data-tone={tone}
						key={text}
						style={{ left: `${left}%`, maxWidth: `${widest}%`, top: `${top}%` }}
					>
						<span className={styles.hidden}>{who}: </span>
						{text}
						<span
							aria-hidden="true"
							className={styles.tail}
							style={{ left: `${tail}%` }}
						/>
					</p>
				))}
				{sfx ? (
					<p
						aria-hidden="true"
						className={styles.sfx}
						style={{
							right: `${sfx.at[0]}%`,
							top: `${sfx.at[1]}%`,
							transform: `rotate(${sfx.tilt}deg)`,
						}}
					>
						{sfx.text}
					</p>
				) : null}
			</div>
		</figure>
	);
}

/**
 * The prologue: a comic in six panels of how titan went dark and came back,
 * after the comics of Valve's update pages. The words are real text over
 * the drawings, so they can be read aloud and translated. Panels below the
 * fold slide in once as they arrive, unless the reader asked for less motion.
 */
export function LegendsComic() {
	const strip = useRef<HTMLOListElement>(null);

	useEffect(() => {
		const root = strip.current;
		const still = window.matchMedia("(prefers-reduced-motion: reduce)");
		if (!root || still.matches) {
			return;
		}
		const watch = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					if (e.isIntersecting && e.target instanceof HTMLElement) {
						e.target.dataset.reveal = "shown";
						watch.unobserve(e.target);
					}
				}
			},
			{ rootMargin: "0px 0px -10% 0px", threshold: 0.15 }
		);
		// Panels already on screen stay put; only those below wait their turn.
		for (const cell of Array.from(root.children)) {
			const below = cell.getBoundingClientRect().top > window.innerHeight;
			if (below && cell instanceof HTMLElement) {
				cell.dataset.reveal = "waiting";
				watch.observe(cell);
			}
		}
		return () => watch.disconnect();
	}, []);

	return (
		<div className={styles.comic}>
			<ol
				aria-label="The prologue, a comic in six panels"
				className={styles.strip}
				ref={strip}
			>
				{PANELS.map((p, i) => (
					<li
						className={styles.cell}
						data-wide={p.wide ? "" : undefined}
						key={p.caption}
						style={{ transitionDelay: `${(i % 2) * 120}ms` }}
					>
						<ComicPanel panel={p} />
					</li>
				))}
			</ol>
		</div>
	);
}
