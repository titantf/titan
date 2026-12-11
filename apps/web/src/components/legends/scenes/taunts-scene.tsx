"use client";

import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";

import { cssVars, LOOKS, Merc, StageBackdrop } from "./taunts-parts";
import styles from "./taunts-scene.module.css";

/** Every taunt in the game, and how many the menu gained. */
const TOTAL = 125;
const ADDED = 26;
/** How long the counter takes to climb, in milliseconds. */
const COUNT_MS = 1600;

/** Mercs in the line at the start, and room on the stage. */
const START = 3;
const MAX = LOOKS.length;
/** Distance between mercs, and where their feet stand on the stage. */
const SPACING = 60;
const FLOOR = 318;

/**
 * Rows of the menu reel. Made-up names, clearly not the game's own: the
 * real list is in the game, this is just the menu spinning.
 */
const REEL: readonly { chip: string; fresh: boolean; name: string }[] = [
	{ chip: "#ef8a4e", fresh: true, name: "The Polite Wave" },
	{ chip: "#5b87a6", fresh: false, name: "Aggressive Nodding" },
	{ chip: "#e9c47a", fresh: true, name: "The Tax Return" },
	{ chip: "#b8413e", fresh: false, name: "Interpretive Sentry" },
	{ chip: "#f6ead0", fresh: false, name: "Slow Clap, Fast" },
	{ chip: "#ef8a4e", fresh: false, name: "Apologetic Bow" },
	{ chip: "#5b87a6", fresh: true, name: "The Long Goodbye" },
	{ chip: "#e9c47a", fresh: false, name: "Spreadsheet Shuffle" },
	{ chip: "#b8413e", fresh: false, name: "Ominous Stretch" },
	{ chip: "#f6ead0", fresh: false, name: "Desk Drummer" },
	{ chip: "#ef8a4e", fresh: true, name: "Polka of Regret" },
	{ chip: "#5b87a6", fresh: false, name: "The Wrong Door" },
	{ chip: "#e9c47a", fresh: false, name: "Formal Shrug" },
	{ chip: "#b8413e", fresh: false, name: "Calm Panic" },
];

/** The reel twice over, so it can loop without a seam. */
const REEL_LOOP = [
	...REEL.map((r) => ({ ...r, key: `a-${r.name}` })),
	...REEL.map((r) => ({ ...r, key: `b-${r.name}` })),
];

/** What the line says at each length, from START to MAX. */
const CONGA_LINES = [
	"Three mercs, one rhythm, no plan.",
	"Four. The one at the back is making it up.",
	"Five. This now counts as a team activity.",
	"Six. Nobody remembers who started it.",
	"Seven. The cart has stopped. Everyone is watching.",
	"Eight. The other team asked to join. Allowed.",
	"Nine. The stage is full. Someone has called the fire marshal.",
] as const;

const RESET_LINE =
	"The fire marshal broke it up. Three mercs refused to leave.";

function congaLine(size: number, reset: boolean): string {
	if (reset) {
		return RESET_LINE;
	}
	return CONGA_LINES[size - START] ?? CONGA_LINES[0];
}

/** Where merc i stands when the line is `size` long: centred, leader right. */
function slotX(i: number, size: number): number {
	return 300 + ((size - 1) / 2 - i) * SPACING;
}

/** True while the node is on screen, so loops only run when seen. */
function useOnScreen(ref: RefObject<Element | null>): boolean {
	const [onScreen, setOnScreen] = useState(false);
	useEffect(() => {
		const node = ref.current;
		if (!node || typeof IntersectionObserver === "undefined") {
			setOnScreen(true);
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => setOnScreen(Boolean(entry?.isIntersecting)),
			{ threshold: 0.2 }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [ref]);
	return onScreen;
}

/**
 * The counter: climbs to 125 the first time the scene is seen. With reduced
 * motion (and in the server's HTML) it simply says 125.
 */
function useCountUp(onScreen: boolean, reduced: boolean): number {
	const [count, setCount] = useState(0);
	const started = useRef(false);
	useEffect(() => {
		if (!onScreen || reduced || started.current) {
			return;
		}
		started.current = true;
		const start = performance.now();
		let frame = 0;
		let finished = false;
		const tick = (now: number) => {
			const t = Math.min(1, (now - start) / COUNT_MS);
			setCount(Math.round((1 - (1 - t) ** 3) * TOTAL));
			if (t < 1) {
				frame = requestAnimationFrame(tick);
			} else {
				finished = true;
			}
		};
		frame = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(frame);
			if (!finished) {
				started.current = false;
			}
		};
	}, [onScreen, reduced]);
	return reduced ? TOTAL : count;
}

/**
 * Chapter IV, Taunts: the taunt menu on the left, counting up to every taunt
 * in the game while its list spins like a slot reel; on the right a stage
 * where a conga line of mercs grows one at a time until the fire marshal
 * turns up. Loops run only while the scene is on screen.
 */
export function TauntsScene() {
	const root = useRef<HTMLDivElement>(null);
	const onScreen = useOnScreen(root);
	const reduced = usePrefersReducedMotion();
	const shown = useCountUp(onScreen, reduced);
	const [size, setSize] = useState(START);
	const [reset, setReset] = useState(false);
	const full = size >= MAX;

	function step() {
		if (full) {
			setSize(START);
			setReset(true);
			return;
		}
		setSize(size + 1);
		setReset(false);
	}

	return (
		<div
			className={styles.scene}
			data-live={onScreen && !reduced ? "" : undefined}
			ref={root}
		>
			<div className={styles.layout}>
				<div className={styles.menu}>
					<div className={styles.menuHead}>
						<p className={styles.menuTitle}>Taunts</p>
						<p
							className={styles.newTag}
							data-shown={shown >= TOTAL ? "" : undefined}
						>
							+{ADDED} new
						</p>
					</div>
					<p className={styles.count}>
						<span aria-hidden="true" className={styles.countNum}>
							{shown}
						</span>
						<span className={styles.srOnly}>{TOTAL} </span>
						<span className={styles.countLabel}>taunts in the menu</span>
					</p>
					<p className={styles.was}>Up from {TOTAL - ADDED}.</p>
					<div aria-hidden="true" className={styles.reel}>
						<ul className={styles.track}>
							{REEL_LOOP.map((row) => (
								<li className={styles.row} key={row.key}>
									<span
										className={styles.chip}
										style={cssVars({ "--chip": row.chip })}
									/>
									<span className={styles.rowName}>{row.name}</span>
									{row.fresh ? (
										<span className={styles.rowNew}>New</span>
									) : null}
								</li>
							))}
						</ul>
					</div>
					<p className={styles.foot}>
						Built from the item schema. New taunts let themselves in.
					</p>
				</div>

				<div className={styles.stage}>
					<svg
						aria-hidden="true"
						className={styles.svg}
						focusable="false"
						preserveAspectRatio="xMidYMid meet"
						viewBox="0 0 600 360"
					>
						<StageBackdrop />
						<g className={styles.line}>
							{LOOKS.slice(0, size).map((look, i) => (
								<g
									className={styles.slot}
									key={look.id}
									style={{
										transform: `translate(${slotX(i, size)}px, ${FLOOR}px)`,
									}}
								>
									<g className={i >= START ? styles.enter : undefined}>
										<g className={styles.dance} style={cssVars({ "--i": i })}>
											<Merc lead={i === 0} look={look} />
										</g>
									</g>
								</g>
							))}
						</g>
					</svg>
				</div>

				<div className={styles.controls}>
					<button className={styles.join} onClick={step} type="button">
						{full ? "Fire marshal says no. Start over" : "Join the conga"}
					</button>
					<p aria-live="polite" className={styles.say} role="status">
						{congaLine(size, reset)}
					</p>
				</div>
			</div>
		</div>
	);
}
