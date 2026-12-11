"use client";

import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { usePrefersReducedMotion } from "@/hooks/use-seasonal-theme";

import {
	BestTag,
	cssVars,
	ROUTER,
	ServersBackdrop,
	TOWERS,
	TowerArt,
	tipOf,
	YouAtDesk,
} from "./servers-parts";
import styles from "./servers-scene.module.css";

/** Seconds a pulse takes to fly out to a tower, and to fly back. */
const OUT = 0.7;
const BACK = 0.7;
/** How high a pulse arcs on its way, in scene units. */
const HOP = 34;

/**
 * One press of Ping: how long each tower thinks before it answers (seconds,
 * in TOWERS order) and the line that goes with the result. An illustration
 * of the idea, not data: no real timings, no real places.
 */
interface Round {
	line: string;
	think: readonly number[];
}

const FIRST: Round = {
	line: "The hill tower answered first. The closest fight wins. We did say that.",
	think: [0.15, 0.5, 0.42, 0.95],
};

const ROUNDS: readonly Round[] = [
	FIRST,
	{
		line: "The harbour tower won this one. The hill tower was on a coffee break.",
		think: [0.55, 0.2, 0.62, 1.05],
	},
	{
		line: "The hill tower again. It is starting to expect this.",
		think: [0.12, 0.46, 0.38, 0.9],
	},
	{
		line: "The far tower won. The internet does not travel in straight lines.",
		think: [0.72, 0.66, 0.84, 0.28],
	},
	{
		line: "The ridge tower, by a whisker. Nobody saw that coming, least of all the ridge.",
		think: [0.24, 0.55, 0.17, 0.9],
	},
	{
		line: "The hill tower. Your router would now like you to play an actual game.",
		think: [0.14, 0.48, 0.44, 1],
	},
];

const OPENING = "Four towers out there tonight. One of them is closest to you.";
const SENDING = "Ping sent. The towers are thinking about it.";

function roundFor(ping: number): Round {
	return ROUNDS[(Math.max(ping, 1) - 1) % ROUNDS.length] ?? FIRST;
}

/** Each tower's answer: the fastest fills its bar, the rest by how close. */
function answersFor(round: Round) {
	const best = Math.min(...round.think);
	return TOWERS.map((t, i) => {
		const think = round.think[i] ?? 1;
		return {
			fill: Math.round(Math.max(0.14, best / think) * 100) / 100,
			id: t.id,
			think,
			winner: think === best,
		};
	});
}

/** Milliseconds from the press until the last answer is home. */
function settleMs(round: Round): number {
	return Math.round((OUT + Math.max(...round.think) + BACK + 0.3) * 1000);
}

function lineFor(ping: number, settled: number): string {
	if (ping === 0) {
		return OPENING;
	}
	if (settled < ping) {
		return SENDING;
	}
	return roundFor(ping).line;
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
			{ threshold: 0.15 }
		);
		observer.observe(node);
		return () => observer.disconnect();
	}, [ref]);
	return onScreen;
}

/** Dotted routes from your router to every tower; the winner's turns gold. */
function Routes({ best }: { best: number }) {
	return (
		<g fill="none" strokeLinecap="round">
			{TOWERS.map((t, i) => {
				const tip = tipOf(t);
				const cx = (ROUTER.x + tip.x) / 2;
				const cy = (ROUTER.y + tip.y) / 2 - 2 * HOP;
				return (
					<path
						className={i === best ? styles.routeBest : styles.route}
						d={`M${ROUTER.x} ${ROUTER.y} Q${cx} ${cy} ${tip.x} ${tip.y}`}
						key={t.id}
					/>
				);
			})}
		</g>
	);
}

/**
 * One ping in flight: a teal pulse out to every tower, a ring when it lands,
 * a gold pulse back after that tower's thinking time, and a ring at home.
 */
function Pulses({ round }: { round: Round }) {
	return (
		<g>
			<circle
				className={`${styles.ring} ${styles.ringOut}`}
				cx={ROUTER.x}
				cy={ROUTER.y}
				r="12"
				style={cssVars({ "--delay": "0s" })}
			/>
			{TOWERS.map((t, i) => {
				const tip = tipOf(t);
				const dx = tip.x - ROUTER.x;
				const dy = tip.y - ROUTER.y;
				const leave = OUT + (round.think[i] ?? 1);
				return (
					<g key={t.id}>
						<g
							className={styles.travel}
							style={cssVars({
								"--delay": "0s",
								"--dur": `${OUT}s`,
								"--dx": `${dx}px`,
								"--dy": `${dy}px`,
							})}
						>
							<g className={styles.hop}>
								<circle
									className={styles.pulseOut}
									cx={ROUTER.x}
									cy={ROUTER.y}
									r="6"
								/>
							</g>
						</g>
						<circle
							className={`${styles.ring} ${styles.ringTower}`}
							cx={tip.x}
							cy={tip.y}
							r="10"
							style={cssVars({ "--delay": `${OUT}s` })}
						/>
						<g
							className={styles.travel}
							style={cssVars({
								"--delay": `${leave}s`,
								"--dur": `${BACK}s`,
								"--dx": `${-dx}px`,
								"--dy": `${-dy}px`,
							})}
						>
							<g className={styles.hop}>
								<circle
									className={styles.pulseBack}
									cx={tip.x}
									cy={tip.y}
									r="6"
								/>
							</g>
						</g>
						<circle
							className={`${styles.ring} ${styles.ringHome}`}
							cx={ROUTER.x}
							cy={ROUTER.y}
							r="9"
							style={cssVars({ "--delay": `${leave + BACK}s` })}
						/>
					</g>
				);
			})}
		</g>
	);
}

/**
 * Chapter III, Servers: night over a map of server towers, and you at your
 * desk in front. Ping sends a pulse to every tower; each answers after its
 * own pause, its bar fills by how fast, and the fastest gets the gold tag.
 * The tower lights blink only while the scene is on screen.
 */
export function ServersScene() {
	const root = useRef<HTMLDivElement>(null);
	const onScreen = useOnScreen(root);
	const reduced = usePrefersReducedMotion();
	const [ping, setPing] = useState(0);
	const [settled, setSettled] = useState(0);
	const timer = useRef(0);

	useEffect(() => () => window.clearTimeout(timer.current), []);

	const round = roundFor(ping);
	const answers = answersFor(round);
	const done = ping > 0 && settled === ping;
	const best = done ? answers.findIndex((a) => a.winner) : -1;
	const bestTower = best >= 0 ? TOWERS[best] : undefined;

	function sendPing() {
		const next = ping + 1;
		window.clearTimeout(timer.current);
		setPing(next);
		if (reduced) {
			setSettled(next);
			return;
		}
		timer.current = window.setTimeout(
			() => setSettled(next),
			settleMs(roundFor(next))
		);
	}

	return (
		<div
			className={styles.scene}
			data-live={onScreen && !reduced ? "" : undefined}
			ref={root}
		>
			<div className={styles.art}>
				<svg
					aria-hidden="true"
					className={styles.svg}
					focusable="false"
					preserveAspectRatio="xMidYMid meet"
					viewBox="0 0 800 500"
				>
					<ServersBackdrop />
					<Routes best={best} />
					{TOWERS.map((t, i) => {
						const answer = answers[i];
						return (
							<TowerArt
								delay={OUT + (answer?.think ?? 1) + BACK}
								fill={ping > 0 ? (answer?.fill ?? 0) : 0}
								index={i}
								key={t.id}
								ping={ping}
								run={ping > 0 && !reduced}
								tower={t}
								winner={i === best}
							/>
						);
					})}
					{ping > settled ? <Pulses key={ping} round={round} /> : null}
					<YouAtDesk cheering={done} />
					{bestTower ? <BestTag key={ping} tower={bestTower} /> : null}
				</svg>
			</div>
			<div className={styles.controls}>
				<button className={styles.ping} onClick={sendPing} type="button">
					{ping === 0 ? "Ping" : "Ping again"}
				</button>
				<p aria-live="polite" className={styles.line} role="status">
					{lineFor(ping, settled)}
				</p>
			</div>
		</div>
	);
}
