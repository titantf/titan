"use client";

import { ROULETTE_WHEEL, rouletteColour } from "@hype/contracts/roulette-rules";
import { type ReactNode, useId, useState } from "react";

import { pocketAngle, wheelTurn } from "./board";
import "./roulette.css";

const WHEEL_LAPS = 2;
const BALL_LAPS = 6;
const OUTER = 90;
const INNER = 60;
/** The ball lies between the numbers and the middle. */
const LANE = 12;
/** The brass studs on the ring the ball runs along. */
const STUDS = [0, 45, 90, 135, 180, 225, 270, 315];
const HALF_POCKET = 180 / ROULETTE_WHEEL.length;

/** A point of the wheel, `angle` degrees clockwise from the top. */
function at(angle: number, radius: number): string {
	const turned = (angle * Math.PI) / 180;
	const x = Math.sin(turned) * radius;
	const y = -Math.cos(turned) * radius;
	// Rounded, so the server and the browser draw the same text.
	return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function wedge(pocket: number): string {
	const from = pocketAngle(pocket) - HALF_POCKET;
	const to = pocketAngle(pocket) + HALF_POCKET;
	return `M${at(from, OUTER)} A${OUTER} ${OUTER} 0 0 1 ${at(to, OUTER)} L${at(to, INNER)} A${INNER} ${INNER} 0 0 0 ${at(from, INNER)} Z`;
}

const WEDGES = ROULETTE_WHEEL.map((pocket) => ({
	angle: pocketAngle(pocket).toFixed(2),
	path: wedge(pocket),
	pocket,
	tone: rouletteColour(pocket),
}));

/**
 * The wheel with the ball at the top. A new `round` turns it to its `pocket`;
 * with less motion it just shows the pocket (roulette.css). Drawn for the eye
 * only: the result is text beside it.
 */
export function RouletteWheel({
	children,
	pocket,
	round,
	turning,
}: {
	/** Shown in the middle of the wheel. */
	children: ReactNode;
	/** Null before the first round of a table. */
	pocket: number | null;
	round: number;
	turning: boolean;
}) {
	const [turn, setTurn] = useState(() => ({
		ball: 0,
		round,
		wheel: -pocketAngle(pocket ?? 0),
	}));
	const id = useId();
	if (turn.round !== round && pocket !== null) {
		setTurn({
			ball: turn.ball - BALL_LAPS * 360,
			round,
			wheel: wheelTurn(turn.wheel, pocket, WHEEL_LAPS),
		});
	}
	return (
		<div
			className="roulette-wheel relative mx-auto aspect-square w-full max-w-60 lg:max-w-72"
			data-turning={turning || undefined}
		>
			<svg aria-hidden="true" className="size-full" viewBox="-100 -100 200 200">
				<defs>
					<linearGradient id={`${id}-wood`} x1="0" x2="0" y1="0" y2="1">
						<stop offset="0" stopColor="#8a5a38" />
						<stop offset="0.5" stopColor="#5d3a22" />
						<stop offset="1" stopColor="#3f2513" />
					</linearGradient>
					<linearGradient id={`${id}-light`} x1="0" x2="0" y1="0" y2="1">
						<stop offset="0" stopColor="#fff" stopOpacity="0.1" />
						<stop offset="0.45" stopColor="#fff" stopOpacity="0" />
						<stop offset="1" stopColor="#000" stopOpacity="0.24" />
					</linearGradient>
					<radialGradient cx="0.38" cy="0.32" id={`${id}-ball`} r="0.7">
						<stop offset="0" stopColor="#fff" />
						<stop offset="0.55" stopColor="#e9e5da" />
						<stop offset="1" stopColor="#a39d8f" />
					</radialGradient>
				</defs>
				<circle fill={`url(#${id}-wood)`} r="99" />
				<circle className="roulette-track" r="93.5" />
				{STUDS.map((angle) => (
					<path
						className="roulette-stud"
						d="M0 -98 L1.5 -95.75 L0 -93.5 L-1.5 -95.75 Z"
						key={angle}
						transform={`rotate(${angle})`}
					/>
				))}
				<g
					className="roulette-turn"
					style={{ transform: `rotate(${turn.wheel.toFixed(2)}deg)` }}
				>
					{WEDGES.map(({ angle, path, pocket: number, tone }) => (
						<g key={number}>
							<path className="roulette-wedge" d={path} data-roulette={tone} />
							<text
								className="roulette-number"
								textAnchor="middle"
								transform={`rotate(${angle}) translate(0 -79)`}
							>
								{number}
							</text>
						</g>
					))}
				</g>
				<circle
					className="roulette-lane"
					r={INNER + LANE / 2}
					strokeWidth={LANE}
				/>
				{/* The light stands still while the wheel turns under it. */}
				<circle fill={`url(#${id}-light)`} r={OUTER} />
				<circle className="roulette-hub" r={INNER} />
				<circle className="roulette-hub-line" r={INNER - 5} />
				{pocket === null ? null : (
					<g
						className="roulette-turn"
						style={{ transform: `rotate(${turn.ball}deg)` }}
					>
						<circle
							className="roulette-ball"
							cy="-67"
							fill={`url(#${id}-ball)`}
							r="4"
						/>
					</g>
				)}
			</svg>
			<div className="absolute inset-0 flex flex-col items-center justify-center text-center">
				{children}
			</div>
		</div>
	);
}
