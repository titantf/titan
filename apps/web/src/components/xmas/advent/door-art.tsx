// One calendar door drawn in SVG: a window with shutters, a house door or
// the tower gate, in each of its states. The states differ in shape, not
// only in colour:
//   future   dark glass with frost in the corners (a house door stays shut)
//   today    shutters closed, light leaking between the slats
//   ready    the same, brighter and gently pulsing, with a halo
//   opened   shutters swung open, warm light, a small cut-out of the gift
//   missed   shutters closed and barred, no light
//   snowed   a snow drift piled against it
// The shutters and the light move with CSS (./advent.css) when a door's
// state changes, so opening today's door swings them without any script.
import type { AdventDoorState } from "@hype/contracts/advent-rules";

import { round1, XMAS } from "../shared/season";
import type { GlyphKind } from "./door-glyphs";
import { Glyph, PaintedNumber } from "./door-glyphs";
import type { PlacedDoor } from "./layout";

const WOOD = "#4b3429";
const WOOD_DARK = "#2a1d19";
const CREAM = "#f7ecd0";
const NAIL = "#6d727f";
const SLATS = [0.2, 0.4, 0.6, 0.8] as const;

/** One shutter leaf (or door leaf): wood, slats, and the light between them. */
function Leaf({
	x,
	y,
	w,
	h,
	side,
	knob = false,
}: {
	x: number;
	y: number;
	w: number;
	h: number;
	side: "l" | "r";
	knob?: boolean;
}) {
	const left = round1(x);
	const right = round1(x + w);
	const slats = SLATS.map((t) => round1(y + h * t));
	return (
		<g className={`adv-leaf adv-leaf-${side}`}>
			<rect fill={WOOD} height={h} rx="1" width={round1(w)} x={left} y={y} />
			{slats.map((sy) => (
				<path
					d={`M ${round1(left + 2)} ${sy} H ${round1(right - 2)}`}
					key={sy}
					stroke={WOOD_DARK}
					strokeWidth="1.2"
				/>
			))}
			{slats.map((sy) => (
				<path
					className="adv-leak"
					d={`M ${round1(left + 3)} ${round1(sy + 1.6)} H ${round1(right - 3)}`}
					key={sy}
					stroke={XMAS.warm}
					strokeLinecap="round"
					strokeWidth="1.4"
				/>
			))}
			{knob ? (
				<circle
					cx={round1(right - 7)}
					cy={round1(y + h * 0.56)}
					fill={XMAS.warmDeep}
					r="2"
				/>
			) : null}
		</g>
	);
}

/** Frost in two corners, the glazing bars and a line of snow on the sill. */
function WindowDressing({ door, trim }: { door: PlacedDoor; trim: string }) {
	const { x, y, w, h, kind } = door;
	const right = round1(x + w);
	const bottom = round1(y + h);
	const cx = round1(x + w / 2);
	const frost = [
		`M ${x} ${bottom} V ${round1(y + h * 0.64)}`,
		`Q ${round1(x + w * 0.3)} ${round1(y + h * 0.78)} ${round1(x + w * 0.44)} ${bottom} Z`,
		`M ${right} ${y} H ${round1(x + w * 0.58)}`,
		`Q ${round1(x + w * 0.76)} ${round1(y + h * 0.16)} ${right} ${round1(y + h * 0.3)} Z`,
	].join(" ");
	const bars =
		kind === "attic"
			? `M ${cx} ${y} V ${bottom}`
			: `M ${cx} ${y} V ${bottom} M ${x} ${round1(y + h * 0.44)} H ${right}`;
	return (
		<>
			<path className="adv-frost" d={frost} fill="#cfe2ff" />
			<path className="adv-mullion" d={bars} stroke={trim} strokeWidth="2" />
			<rect
				fill={XMAS.snow}
				height="4"
				rx="2"
				width={w + 10}
				x={round1(x - 5)}
				y={round1(bottom + 2)}
			/>
		</>
	);
}

/** The plank nailed across a missed door (shown by CSS for that state). */
function Bar({ door }: { door: PlacedDoor }) {
	const { x, y, w, h } = door;
	const top = round1(y + h * 0.62);
	return (
		<g className="adv-bar">
			<rect
				fill={WOOD_DARK}
				height="6"
				rx="1"
				width={w + 10}
				x={round1(x - 5)}
				y={top}
			/>
			<circle cx={round1(x - 1)} cy={round1(top + 3)} fill={NAIL} r="1.3" />
			<circle cx={round1(x + w + 1)} cy={round1(top + 3)} fill={NAIL} r="1.3" />
		</g>
	);
}

/** The drift against a snowed-in door. */
function Drift({ door }: { door: PlacedDoor }) {
	const { x, y, w, h } = door;
	const bottom = round1(y + h + 4);
	const d = [
		`M ${round1(x - 6)} ${bottom} V ${round1(y + h * 0.7)}`,
		`Q ${round1(x + w * 0.28)} ${round1(y + h * 0.42)} ${round1(x + w * 0.6)} ${round1(y + h * 0.6)}`,
		`Q ${round1(x + w * 0.84)} ${round1(y + h * 0.7)} ${round1(x + w + 6)} ${round1(y + h * 0.54)}`,
		`V ${bottom} Z`,
	].join(" ");
	return <path d={d} fill={XMAS.snow} />;
}

const RADIUS = { attic: 13, door: 3, gate: 12, window: 2 } as const;

/** Where the number is painted: on the leaves, on the glass, or small on top. */
function numberPlace(door: PlacedDoor, state: AdventDoorState) {
	const attic = door.kind === "attic";
	if (state === "opened") {
		return { scale: 0.6, tilt: 0, y: door.y + (attic ? 8 : 10) };
	}
	return {
		scale: round1(door.numberScale * (attic ? 0.78 : 1)),
		tilt: door.numberTilt,
		y: round1(door.y + door.h * (state === "snowed" ? 0.3 : 0.5)),
	};
}

/**
 * A door in its state. `glyph` is the cut-out shown once it is opened;
 * `trim` is the building's trim colour (the frame).
 */
export function DoorArt({
	door,
	state,
	snowReady,
	glyph,
	trim,
}: {
	door: PlacedDoor;
	state: AdventDoorState;
	snowReady: boolean;
	glyph: GlyphKind | null;
	trim: string;
}) {
	const { x, y, w, h, kind } = door;
	const rx = RADIUS[kind];
	const cx = round1(x + w / 2);
	const windowLike = kind === "window" || kind === "attic";
	// A window's shutters stand open until its day; a house door stays shut.
	const leafOpen =
		state === "opened" ||
		(windowLike && (state === "future" || state === "snowed"));
	const number = numberPlace(door, state);
	return (
		<g
			className="adv-door"
			data-leaf={leafOpen ? "open" : "closed"}
			data-snow-ready={snowReady ? "true" : undefined}
			data-state={state}
		>
			<circle
				className="adv-halo"
				cx={cx}
				cy={round1(y + h / 2)}
				fill="url(#adv-halo)"
				r={round1(Math.max(w, h) * 1.15)}
			/>
			<rect
				fill={trim}
				height={h + 6}
				rx={rx + 2}
				width={w + 6}
				x={round1(x - 3)}
				y={round1(y - 3)}
			/>
			<rect fill={XMAS.ink} height={h} rx={rx} width={w} x={x} y={y} />
			<rect
				className="adv-light"
				fill={XMAS.warm}
				height={h}
				rx={rx}
				width={w}
				x={x}
				y={y}
			/>
			{windowLike ? <WindowDressing door={door} trim={trim} /> : null}
			{glyph ? (
				<g
					className="adv-glyph"
					transform={`translate(${cx} ${round1(y + h * (kind === "attic" ? 0.64 : 0.6))}) scale(${kind === "attic" ? 0.8 : 1.15})`}
				>
					<Glyph kind={glyph} />
				</g>
			) : null}
			{kind === "door" ? (
				<Leaf h={h} knob side="l" w={w} x={x} y={y} />
			) : (
				<>
					<Leaf h={h} side="l" w={w / 2} x={x} y={y} />
					<Leaf h={h} side="r" w={w / 2} x={x + w / 2} y={y} />
					<path
						className="adv-leak adv-gap"
						d={`M ${cx} ${round1(y + 2)} V ${round1(y + h - 2)}`}
						stroke={XMAS.warmPale}
						strokeWidth="1.6"
					/>
				</>
			)}
			<Bar door={door} />
			{state === "snowed" ? <Drift door={door} /> : null}
			<PaintedNumber
				className="adv-number"
				colour={state === "opened" ? XMAS.emberInk : CREAM}
				cx={cx}
				cy={number.y}
				scale={number.scale}
				tilt={number.tilt}
				value={door.day}
			/>
		</g>
	);
}

/** A window of a building that is not a calendar door: dark, no number. */
export function PlainWindow({
	slot,
	trim,
}: {
	slot: { h: number; kind: string; w: number; x: number; y: number };
	trim: string;
}) {
	const { x, y, w, h } = slot;
	const attic = slot.kind === "attic";
	const cx = round1(x + w / 2);
	if (slot.kind === "door") {
		return (
			<g>
				<rect
					fill={trim}
					height={h + 4}
					rx="4"
					width={w + 4}
					x={round1(x - 2)}
					y={round1(y - 2)}
				/>
				<rect fill={WOOD} height={h} rx="2" width={w} x={x} y={y} />
				<circle
					cx={round1(x + w - 7)}
					cy={round1(y + h * 0.56)}
					fill={XMAS.warmDeep}
					r="2"
				/>
			</g>
		);
	}
	return (
		<g opacity="0.9">
			<rect
				fill={trim}
				height={h + 4}
				rx={attic ? 14 : 2}
				width={w + 4}
				x={round1(x - 2)}
				y={round1(y - 2)}
			/>
			<rect
				fill="#0f1b38"
				height={h}
				rx={attic ? 13 : 1}
				width={w}
				x={x}
				y={y}
			/>
			<path
				d={`M ${cx} ${y} V ${round1(y + h)} M ${x} ${round1(y + h * 0.44)} H ${round1(x + w)}`}
				stroke={trim}
				strokeWidth="1.6"
			/>
		</g>
	);
}
