// The buildings of the advent town, as SVG children: a house (leaning, with
// a gable, a steep or a mansard roof), the shop with its awning and the
// clock tower. The tree, lamps and far roofs are in ./scene-props.tsx.
// No hooks and no random numbers here: every size comes from ./layout.ts.
import type { ReactNode } from "react";

import { round1, XMAS } from "../shared/season";
import type { Building } from "./layout";
import { SCENE } from "./layout";

const G = SCENE.ground;
const FLOOR = 84;
const PLINTH = 12;
const BRICK = "#2b2532";

/** Snow lying along a line: a thick round stroke. */
function SnowLine({ d, width = 8 }: { d: string; width?: number }) {
	return (
		<path
			d={d}
			fill="none"
			stroke={XMAS.snow}
			strokeLinecap="round"
			strokeLinejoin="round"
			strokeWidth={width}
		/>
	);
}

function Chimney({ b }: { b: Building }) {
	if (b.chimney === null) {
		return null;
	}
	const x = b.chimney;
	const top = round1(b.bodyTop - b.roofHeight * 0.5 - 34);
	return (
		<>
			<rect fill={BRICK} height="60" width="16" x={round1(x - 8)} y={top} />
			<rect
				fill={XMAS.snow}
				height="6"
				rx="3"
				width="22"
				x={round1(x - 11)}
				y={round1(top - 4)}
			/>
		</>
	);
}

function Roof({ b }: { b: Building }) {
	// A house roof overhangs its walls; the spire sits just inside the tower.
	const over = b.roof === "spire" ? -1 : 9;
	const left = b.x - over;
	const right = b.x + b.w + over;
	const mid = round1(b.x + b.w / 2);
	const top = b.bodyTop - b.roofHeight;
	if (b.roof === "mansard") {
		const a = b.x + 13;
		const z = b.x + b.w - 13;
		return (
			<>
				<path
					d={`M ${left + 2} ${b.bodyTop} L ${a} ${top} H ${z} L ${right - 2} ${b.bodyTop} Z`}
					fill={b.roofFill}
				/>
				<SnowLine d={`M ${a + 2} ${top} H ${z - 2}`} width={9} />
				<SnowLine
					d={`M ${left + 4} ${b.bodyTop - 2} H ${right - 4}`}
					width={5}
				/>
			</>
		);
	}
	// A gable end to the street: wall up to the ridge, the roof as two edges.
	const slopes = `M ${left} ${b.bodyTop} L ${mid} ${top} L ${right} ${b.bodyTop}`;
	return (
		<>
			<path d={`${slopes} Z`} fill={b.roof === "spire" ? b.roofFill : b.wall} />
			<path
				d={slopes}
				fill="none"
				stroke={b.roofFill}
				strokeLinejoin="round"
				strokeWidth="11"
			/>
			<SnowLine
				d={`M ${left} ${b.bodyTop - 5} L ${mid} ${top - 5} L ${right} ${b.bodyTop - 5}`}
				width={7}
			/>
		</>
	);
}

function HouseBody({ b }: { b: Building }) {
	const beams = Array.from({ length: b.floors - 1 }, (_, i) =>
		round1(G - PLINTH - (i + 1) * FLOOR)
	);
	return (
		<>
			<rect
				fill={b.wall}
				height={G - b.bodyTop + 8}
				width={b.w}
				x={b.x}
				y={b.bodyTop}
			/>
			{beams.map((y) => (
				<rect
					fill={b.trim}
					height="3"
					key={y}
					opacity="0.5"
					width={b.w}
					x={b.x}
					y={y}
				/>
			))}
			<rect
				fill={b.trim}
				height={G - b.bodyTop}
				opacity="0.4"
				width="4"
				x={b.x}
				y={b.bodyTop}
			/>
			<rect
				fill={b.trim}
				height={G - b.bodyTop}
				opacity="0.4"
				width="4"
				x={b.x + b.w - 4}
				y={b.bodyTop}
			/>
			<rect
				fill="#000000"
				height={PLINTH + 8}
				opacity="0.22"
				width={b.w}
				x={b.x}
				y={G - PLINTH}
			/>
		</>
	);
}

/** The shop front: a lit display window and a striped awning over it. */
function ShopFront({ b }: { b: Building }) {
	const stripes = Array.from(
		{ length: Math.floor((b.w - 4) / 14) },
		(_, i) => i
	);
	const wx = b.x + 16;
	const wy = 474;
	return (
		<>
			<rect
				fill={b.trim}
				height="62"
				rx="2"
				width="112"
				x={wx - 4}
				y={wy - 4}
			/>
			<rect fill="#a9772d" height="54" width="104" x={wx} y={wy} />
			<path
				d={`M ${wx + 12} ${wy + 54} v -16 h 16 v 16 Z M ${wx + 40} ${wy + 54} v -26 h 20 v 26 Z M ${wx + 72} ${wy + 54} v -12 h 18 v 12 Z`}
				fill={XMAS.emberInk}
			/>
			<path
				d={`M ${wx + 35} ${wy} v 54 M ${wx + 69} ${wy} v 54`}
				stroke={b.trim}
				strokeWidth="2"
			/>
			<rect fill="#efe3c8" height="16" width={b.w - 4} x={b.x + 2} y="452" />
			{stripes.map((i) => (
				<g key={i}>
					{i % 2 === 0 ? (
						<rect
							fill={XMAS.red}
							height="16"
							width="14"
							x={b.x + 2 + i * 14}
							y="452"
						/>
					) : null}
					<circle
						cx={b.x + 9 + i * 14}
						cy="468"
						fill={i % 2 === 0 ? XMAS.red : "#efe3c8"}
						r="7"
					/>
				</g>
			))}
			<SnowLine d={`M ${b.x + 6} 451 H ${b.x + b.w - 6}`} width={5} />
		</>
	);
}

/** The tower: tapering stone, a lit clock at five to midnight, a spire. */
function TowerBody({ b }: { b: Building }) {
	const cx = round1(b.x + b.w / 2);
	const cy = 222;
	return (
		<>
			<path
				d={`M ${b.x} ${G + 8} L ${b.x + 8} ${b.bodyTop} H ${b.x + b.w - 8} L ${b.x + b.w} ${G + 8} Z`}
				fill={b.wall}
			/>
			<rect
				fill={b.trim}
				height="10"
				width={b.w - 4}
				x={b.x + 2}
				y={b.bodyTop - 4}
			/>
			<path
				d={`M ${b.x + 5} 308 H ${b.x + b.w - 5} M ${b.x + 3} 424 H ${b.x + b.w - 3}`}
				opacity="0.5"
				stroke={b.trim}
				strokeWidth="3"
			/>
			<circle cx={cx} cy={cy} fill={b.trim} r="28" />
			<circle cx={cx} cy={cy} fill={XMAS.warmPale} r="23" />
			<path
				d={`M ${cx} ${cy - 21} v 4 M ${cx} ${cy + 17} v 4 M ${cx - 21} ${cy} h 4 M ${cx + 17} ${cy} h 4`}
				stroke={XMAS.emberInk}
				strokeLinecap="round"
				strokeWidth="2"
			/>
			<path
				d={`M ${cx} ${cy} L ${cx - 8.5} ${cy - 15} M ${cx} ${cy} L ${cx - 1.5} ${cy - 11}`}
				stroke={XMAS.emberInk}
				strokeLinecap="round"
				strokeWidth="2.6"
			/>
			<circle cx={cx} cy={cy} fill={XMAS.emberInk} r="2.4" />
		</>
	);
}

/**
 * One building with everything on it. `children` are its calendar doors,
 * drawn inside the same leaning group so they lean with the walls.
 */
export function BuildingArt({
	b,
	children,
}: {
	b: Building;
	children?: ReactNode;
}) {
	return (
		<g transform={`matrix(1 0 ${b.lean} 1 ${round1(-b.lean * G)} 0)`}>
			{b.kind === "tower" ? null : <Chimney b={b} />}
			{b.kind === "tower" ? <TowerBody b={b} /> : <HouseBody b={b} />}
			<Roof b={b} />
			{b.kind === "tower" ? (
				<circle
					cx={round1(b.x + b.w / 2)}
					cy={b.bodyTop - b.roofHeight - 8}
					fill={XMAS.warm}
					r="4"
				/>
			) : null}
			{b.kind === "shop" ? <ShopFront b={b} /> : null}
			{children}
		</g>
	);
}
