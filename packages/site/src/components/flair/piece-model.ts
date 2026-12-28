// How a nameplate, an avatar frame and a name style a player designed (#1630)
// is drawn: the numbers behind piece-art.tsx and piece-name.tsx. No React, no
// DOM. Tested in apps/web (components/flair/piece-art.test.tsx).
import type {
	FramePiece,
	FrameShape,
	NamePiece,
} from "@hype/contracts/flair-piece";
import type { CSSProperties } from "react";

import { uploadSrc } from "@/lib/art-src";

/** The colours as one CSS picture; one colour is a blend of itself. */
export const blend = (angle: number, colours: readonly string[]): string =>
	`linear-gradient(${angle}deg, ${(colours.length > 1 ? colours : [...colours, ...colours]).join(", ")})`;

/** Where the picture of an upload is (the public media bucket). */
export const uploadUrl = (upload: string): string =>
	`https://media.titan.tf/uploads/${upload}.webp`;

/**
 * The picture a worn nameplate or frame shows: the copy 1024 wide (#1459).
 * What a player uploads can be 3000px square, 525 KB behind one name in a list.
 */
export const pieceSrc = (upload: string): string => {
	const url = uploadUrl(upload);
	return uploadSrc(url) ?? url;
};

/** An element id from a Flair id, the same on the server and in the browser. */
export const paintId = (id: string): string =>
	`piece-${id.replace(/[^\w-]|_/g, "-")}`;

/* --------------------------------- frames --------------------------------- */

/** The box of a frame is 132 wide, the avatar in its middle 100. */
export const CENTER = 66;
/** The line starts just inside the edge of the avatar, so no gap shows. */
const EDGE = 49.5;

export interface FrameLine {
	/** Dash and gap, in parts of `parts`. */
	dash?: string;
	parts?: number;
	/** Points of a line that is no circle. */
	points?: string;
	r?: number;
	round?: boolean;
	width: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** Points around the avatar, `radii` in turn, the first one at the top. */
const around = (count: number, radii: readonly number[]): string =>
	Array.from({ length: count }, (_, i) => {
		const turn = (i / count) * 2 * Math.PI;
		const r = radii[i % radii.length] ?? 0;
		return `${round(CENTER + r * Math.sin(turn))},${round(CENTER - r * Math.cos(turn))}`;
	}).join(" ");

const circle = (width: number, from = EDGE): FrameLine => ({
	r: round(from + width / 2),
	width: round(width),
});

/** The lines of every shape but the laurel, for a line this wide. */
const LINES: Readonly<
	Record<Exclude<FrameShape, "laurel">, (width: number) => FrameLine[]>
> = {
	dashes: (width) => [{ ...circle(width), dash: "0.64 0.36", parts: 24 }],
	dots: (width) => {
		const line = circle(width);
		// Dots of the line's width with most of a dot between them.
		const parts = Math.round((2 * Math.PI * (line.r ?? 0)) / (width * 1.8 + 1));
		return [{ ...line, dash: "0 1", parts, round: true }];
	},
	double: (width) => {
		const line = Math.max(1.2, width * 0.42);
		return [circle(line), circle(line, EDGE + line + 1.5 + width * 0.2)];
	},
	gear: (width) => {
		const rim = width * 0.55;
		return [
			circle(rim),
			{
				...circle(width * 0.7 + 1, EDGE + rim - 0.5),
				dash: "0.5 0.5",
				parts: 16,
			},
		];
	},
	hexagon: (width) => [
		{
			points: around(6, [round((EDGE + width / 2) / Math.cos(Math.PI / 6))]),
			round: true,
			width,
		},
	],
	ring: (width) => [circle(width)],
	star: (width) => {
		const line = 1.5 + width * 0.35;
		const inner = EDGE + line / 2;
		return [
			{
				points: around(24, [inner + 4 + width * 0.7, inner]),
				round: true,
				width: line,
			},
		];
	},
};

export const frameLines = ({ shape, width }: FramePiece): FrameLine[] =>
	shape === "laurel" ? [] : LINES[shape](width);

/** Half the length and half the width of a laurel leaf. */
export const laurelLeaf = (width: number) => ({
	leaf: round(5.2 + width * 0.45),
	thick: round(1.7 + width * 0.3),
});

/** The soft copies of the line behind it: how much wider, how strong. */
export const glowOf = (
	glow: number
): readonly { grow: number; opacity: number }[] =>
	glow > 0
		? [
				{ grow: glow * 5, opacity: 0.16 },
				{ grow: glow * 2.4, opacity: 0.28 },
			]
		: [];

/* ---------------------------------- names --------------------------------- */

/** A shadow on every side: the line around the letters. */
const outlineOf = (outline: NamePiece["outline"]): string[] => {
	if (!outline) {
		return [];
	}
	const size = `${round(outline.width * 0.035)}em`;
	return [`${size} 0`, `-${size} 0`, `0 ${size}`, `0 -${size}`].map(
		(at) => `drop-shadow(${at} 0 ${outline.colour})`
	);
};

/** The blend of a name: one that sweeps ends as it starts, so it can repeat. */
const nameBlend = ({ move }: NamePiece, colours: readonly string[]): string =>
	blend(90, move === "sweep" ? [...colours, ...colours.slice(0, 1)] : colours);

/**
 * The look of the letters. The outline and the glow are shadows of the
 * finished letters (`filter`): a text shadow would show through them, for the
 * colours of a blend lie behind the text. All of it is custom properties, so
 * the quiet look and "Show other players' flair" can take the style away.
 */
export function nameVars(piece: NamePiece, family: string | null) {
	const outline = outlineOf(piece.outline);
	const lit = (colours: readonly string[]) =>
		[
			...outline,
			...(piece.glow > 0
				? [`drop-shadow(0 0 ${round(piece.glow * 0.14)}em ${colours[0]})`]
				: []),
		].join(" ") || "none";
	return {
		"--day": nameBlend(piece, piece.day),
		"--day-lit": lit(piece.day),
		"--night": nameBlend(piece, piece.night),
		"--night-lit": lit(piece.night),
		"--face": family ? `"${family}", var(--font-hanken)` : "inherit",
		"--space": `${piece.spacing / 100}em`,
		"--weight": piece.weight,
	} as CSSProperties;
}
