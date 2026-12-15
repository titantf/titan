import type { ReactNode } from "react";

import { MarkShapes } from "@/components/site/logo";
import { MARK_VIEW_BOX } from "@/lib/brand-mark";

import type { BrandMaterial } from "./spec";

/**
 * Shared pieces of the brand card art (brand-card-art.tsx): sizes, the
 * materials, the engraving and brushing, the ticket outline, the placed mark,
 * the bevel and the live layers that brand-cards.css moves.
 */
export const CARD_W = 1000;
export const CARD_H = 630;
export const RADIUS = 44;
export const FONT =
	"var(--font-mona-sans), 'Mona Sans', ui-sans-serif, system-ui";
export const TITAN_BLUE = "#4BDEFF";
export const INK = "#111921";

export interface Material {
	/** Print colour for the words and the mark. */
	ink: string;
	/** Words in gold leaf instead of flat ink. */
	leaf?: boolean;
	/** Light, mid and dark of the surface, top left to bottom right. */
	stops: readonly [string, string, string];
	texture: "guilloche" | "brushed";
}

export const MATERIALS: Record<BrandMaterial, Material> = {
	blue: {
		ink: "#08303D",
		stops: ["#8CEEFF", TITAN_BLUE, "#1C9FCC"],
		texture: "guilloche",
	},
	gold: {
		ink: "#3A2608",
		stops: ["#FFEDB3", "#E2B65C", "#A2741F"],
		texture: "brushed",
	},
	green: {
		ink: "#132108",
		stops: ["#A9D374", "#729E42", "#43652A"],
		texture: "guilloche",
	},
	holo: {
		ink: "#FFFFFF",
		stops: ["#24303D", "#111921", "#05080C"],
		texture: "guilloche",
	},
	obsidian: {
		ink: "#F1CF7A",
		leaf: true,
		stops: ["#3A414B", "#181C22", "#060709"],
		texture: "brushed",
	},
	red: {
		ink: "#FFF1E8",
		stops: ["#E2645C", "#B8383B", "#781E23"],
		texture: "guilloche",
	},
	steel: {
		ink: "#18212C",
		stops: ["#F6F8FA", "#C1C8D1", "#848E9A"],
		texture: "brushed",
	},
	yellow: {
		ink: "#3A1806",
		stops: ["#FFC98A", "#F29A42", "#BC5F1C"],
		texture: "guilloche",
	},
};

/** The 2026 accent, as flat colours for still art (the live card drifts it). */
export const ACCENT_2026 = [
	"#FFB857",
	"#FF50AD",
	"#E036FF",
	"#737EFF",
	"#3EF1FF",
	"#69FFA0",
	"#D2FF50",
] as const;

/** A guilloche rosette, like the engraving on a banknote, computed once. */
export const ROSETTE = (() => {
	const paths: string[] = [];
	const cx = 770;
	const cy = 300;
	for (let ring = 0; ring < 12; ring += 1) {
		const base = 120 + ring * 26;
		const amp = 18 + (ring % 3) * 6;
		const lobes = 9 + (ring % 2) * 3;
		let d = "";
		for (let step = 0; step <= 180; step += 1) {
			const t = (step / 180) * Math.PI * 2;
			const r = base + amp * Math.sin(lobes * t + ring * 0.7);
			const x = (cx + r * Math.cos(t)).toFixed(1);
			const y = (cy + r * Math.sin(t)).toFixed(1);
			d += `${step === 0 ? "M" : "L"}${x} ${y}`;
		}
		paths.push(`${d}Z`);
	}
	return paths;
})();

/** Brushed metal: hairlines of varied strength, repeated down the card. */
export const BRUSH = Array.from({ length: 22 }, (_, i) => ({
	o: (((i * 37) % 11) / 11) * 0.5 + 0.12,
	y: i * 3 + ((i * 7) % 3) * 0.6,
}));

/** The ticket outline: a rounded card with a notch above and below the stub. */
export const STUB_X = 690;
const NOTCH = 36;
export const TICKET_PATH = [
	`M${RADIUS} 0H${STUB_X - NOTCH}`,
	`A${NOTCH} ${NOTCH} 0 0 0 ${STUB_X + NOTCH} 0`,
	`H${CARD_W - RADIUS}A${RADIUS} ${RADIUS} 0 0 1 ${CARD_W} ${RADIUS}`,
	`V${CARD_H - RADIUS}A${RADIUS} ${RADIUS} 0 0 1 ${CARD_W - RADIUS} ${CARD_H}`,
	`H${STUB_X + NOTCH}A${NOTCH} ${NOTCH} 0 0 0 ${STUB_X - NOTCH} ${CARD_H}`,
	`H${RADIUS}A${RADIUS} ${RADIUS} 0 0 1 0 ${CARD_H - RADIUS}`,
	`V${RADIUS}A${RADIUS} ${RADIUS} 0 0 1 ${RADIUS} 0Z`,
].join("");

/**
 * The Titan mark placed by height in card units. A flat colour paints it
 * directly; a gradient (`url(#…)`, pass `maskId`) fills it through a mask,
 * because the mark's shapes draw in `currentColor`.
 */
export function Mark({
	x,
	y,
	height,
	color,
	opacity,
	cut,
	maskId,
}: {
	x: number;
	y: number;
	height: number;
	color: string;
	opacity?: number | string;
	cut?: "small" | "tiny";
	maskId?: string;
}) {
	const width = (height * 740) / 1008;
	const shapes = (paint: string) => (
		<svg
			aria-hidden="true"
			height={height}
			style={{ color: paint }}
			viewBox={MARK_VIEW_BOX}
			width={width}
			x={x}
			y={y}
		>
			<MarkShapes small={cut === "small"} tiny={cut === "tiny"} />
		</svg>
	);
	if (maskId) {
		return (
			<>
				<defs>
					<mask id={maskId} maskUnits="userSpaceOnUse">
						{shapes("#fff")}
					</mask>
				</defs>
				<rect
					fill={color}
					height={height}
					mask={`url(#${maskId})`}
					opacity={opacity}
					width={width}
					x={x}
					y={y}
				/>
			</>
		);
	}
	return <g opacity={opacity}>{shapes(color)}</g>;
}

/** Light from above on the card's face, and the shade along its lower edge. */
export function Bevel({ id, shape }: { id: string; shape: ReactNode }) {
	return (
		<>
			<defs>
				<linearGradient id={`${id}-bevel`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#fff" stopOpacity="0.34" />
					<stop offset="0.32" stopColor="#fff" stopOpacity="0" />
					<stop offset="0.78" stopColor="#000" stopOpacity="0" />
					<stop offset="1" stopColor="#000" stopOpacity="0.22" />
				</linearGradient>
			</defs>
			<g fill={`url(#${id}-bevel)`}>{shape}</g>
		</>
	);
}

/** The 2026 accent at four times the card's width, for the drifting foil. */
const DRIFT_STOPS = [...ACCENT_2026, ACCENT_2026[0]].map((color, i, all) => ({
	color,
	offset: i / (all.length - 1),
}));

/**
 * The layers that move (brand-cards.css): a soft light that follows the
 * pointer, a bright glint across metal and foil, and the 2026 foil drifting
 * slowly so only a couple of its colours show at once. All clipped to the
 * card's own outline.
 */
export function LiveLayers({
	id,
	shape,
	drift,
	glint,
}: {
	id: string;
	shape: ReactNode;
	drift: "none" | "card" | "stub";
	glint: boolean;
}) {
	return (
		<>
			<defs>
				<clipPath id={`${id}-live`}>{shape}</clipPath>
				<clipPath id={`${id}-stubclip`}>
					<rect height={CARD_H} width={CARD_W - STUB_X} x={STUB_X} />
				</clipPath>
				<radialGradient id={`${id}-sheen`}>
					<stop offset="0" stopColor="#fff" stopOpacity="0.55" />
					<stop offset="0.5" stopColor="#fff" stopOpacity="0.12" />
					<stop offset="1" stopColor="#fff" stopOpacity="0" />
				</radialGradient>
				<linearGradient id={`${id}-glint`} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor="#fff" stopOpacity="0" />
					<stop offset="0.5" stopColor="#fff" stopOpacity="0.6" />
					<stop offset="1" stopColor="#fff" stopOpacity="0" />
				</linearGradient>
				<linearGradient
					gradientUnits="userSpaceOnUse"
					id={`${id}-drift`}
					x1="0"
					x2={CARD_W * 4}
					y1="0"
					y2="0"
				>
					{DRIFT_STOPS.map((stop) => (
						<stop
							key={stop.offset}
							offset={stop.offset}
							stopColor={stop.color}
						/>
					))}
				</linearGradient>
			</defs>
			<g clipPath={`url(#${id}-live)`}>
				{drift === "none" ? null : (
					<g clipPath={drift === "stub" ? `url(#${id}-stubclip)` : undefined}>
						<rect
							className="bc-drift"
							data-on={drift}
							fill={`url(#${id}-drift)`}
							height={CARD_H}
							width={CARD_W * 4}
						/>
					</g>
				)}
				{glint ? (
					<rect
						className="bc-glint"
						fill={`url(#${id}-glint)`}
						height={CARD_H * 2}
						width="360"
						x="-360"
						y={-CARD_H / 2}
					/>
				) : null}
				<circle className="bc-sheen" fill={`url(#${id}-sheen)`} r="600" />
			</g>
		</>
	);
}
