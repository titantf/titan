import type { GuildEmblem } from "../types";
import type { BannerPaints } from "./banner-model";

// The ten emblems as heraldic charges: one solid shape each, drawn on a 48 by
// 48 grid, with a few inner lines in a deep tone of the field. No icon font.

interface Part {
	d: string;
	/** Inner line: painted in the deep tone, over the shape. */
	line?: boolean;
	/** Set: a stroked line of this width instead of a filled shape. */
	stroke?: number;
}

const ellipse = (cx: number, cy: number, rx: number, ry = rx): string =>
	`M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;

export const EMBLEM_ART: Record<
	GuildEmblem,
	{ parts: Part[]; transform?: string }
> = {
	bolt: { parts: [{ d: "M29 2L9 27H21L17 46L39 20H27Z" }] },
	crosshair: {
		parts: [
			{ d: ellipse(24, 24, 13), stroke: 4.6 },
			{ d: "M24 2V14M24 34V46M2 24H14M34 24H46", stroke: 4.6 },
			{ d: ellipse(24, 24, 3) },
		],
	},
	crown: {
		parts: [
			{ d: "M5 15L14.5 25L24 9L33.5 25L43 15L39 36H9Z" },
			{ d: "M9 38.5H39V43.5H9Z" },
			{ d: ellipse(5, 13.5, 3.1) },
			{ d: ellipse(24, 7, 3.3) },
			{ d: ellipse(43, 13.5, 3.1) },
			{ d: "M24 23L27.2 28L24 33L20.8 28Z", line: true },
		],
	},
	flame: {
		parts: [
			{
				d: "M24 2C26 11 37 15 37 28C37 37.5 31 45 24 45C17 45 11 37.5 11 28C11 22 14 18.5 17 15C17.5 19 19 21 21.5 22C21 15 21.5 8 24 2Z",
			},
			{
				d: "M24 25C26 29 30 30.5 30 35.5C30 39.5 27.5 42 24 42C20.5 42 18 39.5 18 35.5C18 32 22 30 24 25Z",
				line: true,
			},
		],
	},
	rocket: {
		parts: [
			{ d: "M24 1C29.5 6.5 31.5 14 31.5 23V34H16.5V23C16.5 14 18.5 6.5 24 1Z" },
			{ d: "M16.5 22L8.5 33V41.5L16.5 35.5Z" },
			{ d: "M31.5 22L39.5 33V41.5L31.5 35.5Z" },
			{ d: "M20 36H28L26.5 41L24 47L21.5 41Z" },
			{ d: ellipse(24, 16, 3.6), line: true },
		],
		transform:
			"rotate(45 24 24) translate(24 24) scale(1.12) translate(-24 -25)",
	},
	shield: {
		parts: [
			{ d: "M7 4H41V22C41 33.5 33.5 40.5 24 45C14.5 40.5 7 33.5 7 22Z" },
			{ d: "M24 4V44.5M7 18.5H41", line: true, stroke: 5 },
		],
	},
	skull: {
		parts: [
			{
				d: "M24 4C13 4 6.5 11.5 6.5 21C6.5 26.5 9 30.5 13 33V38.5C13 40.4 14.6 42 16.5 42H31.5C33.4 42 35 40.4 35 38.5V33C39 30.5 41.5 26.5 41.5 21C41.5 11.5 35 4 24 4Z",
			},
			{ d: ellipse(16.5, 21.5, 4.7, 5.3), line: true },
			{ d: ellipse(31.5, 21.5, 4.7, 5.3), line: true },
			{ d: "M24 27L21.2 32.5H26.8Z", line: true },
			{ d: "M20 36.5V42M24 36.5V42M28 36.5V42", line: true, stroke: 1.9 },
		],
	},
	star: {
		parts: [
			{
				d: "M24 3L29.2 17.8L44.9 18.2L32.4 27.7L36.9 42.8L24 33.9L11.1 42.8L15.6 27.7L3.1 18.2L18.8 17.8Z",
			},
		],
	},
	sword: {
		parts: [
			{ d: "M24 0.5L28.2 7.5V32H19.8V7.5Z" },
			{
				d: "M13.5 31.5H34.5A2.5 2.5 0 0 1 34.5 36.5H13.5A2.5 2.5 0 0 1 13.5 31.5Z",
			},
			{ d: "M21.6 36H26.4V42.5H21.6Z" },
			{ d: ellipse(24, 44.3, 3.2) },
			{ d: "M24 9V28.5", line: true, stroke: 1.7 },
		],
	},
	wrench: {
		parts: [
			{ d: "M28 2.83A10 10 0 1 1 20 2.83V11A4 4 0 0 0 28 11Z" },
			{ d: "M20.2 20H27.8V42.2A3.8 3.8 0 0 1 20.2 42.2Z" },
			{ d: ellipse(24, 41.6, 1.7), line: true },
		],
		transform:
			"rotate(45 24 24) translate(24 24) scale(1.2) translate(-24 -24)",
	},
};

export const EMBLEM_LABELS: Record<GuildEmblem, string> = {
	bolt: "Bolt",
	crosshair: "Crosshair",
	crown: "Crown",
	flame: "Flame",
	rocket: "Rocket",
	shield: "Shield",
	skull: "Skull",
	star: "Star",
	sword: "Sword",
	wrench: "Wrench",
};

export const isEmblem = (key: string): key is GuildEmblem =>
	Object.hasOwn(EMBLEM_ART, key);

/**
 * One emblem, as SVG children on a 48 by 48 grid (wrap it in a positioned
 * `<g>`). `outline` is the width of the deep edge around the white shape; it
 * is what keeps white readable on orange, green and teal.
 */
export function EmblemArt({
	emblem,
	outline,
	paints,
}: {
	emblem: string;
	outline: number;
	paints: BannerPaints;
}) {
	const art = EMBLEM_ART[isEmblem(emblem) ? emblem : "shield"];
	const shapes = art.parts.filter((p) => !p.line);
	const lines = art.parts.filter((p) => p.line);
	return (
		<g strokeLinejoin="round" transform={art.transform}>
			{paints.darkInk || outline <= 0
				? null
				: shapes.map((p) => (
						<path
							d={p.d}
							fill={p.stroke ? "none" : paints.deep}
							key={`edge-${p.d}`}
							stroke={paints.deep}
							strokeWidth={(p.stroke ?? 0) + outline * 2}
						/>
					))}
			{shapes.map((p) => (
				<path
					d={p.d}
					fill={p.stroke ? "none" : paints.ink}
					key={p.d}
					stroke={p.stroke ? paints.ink : undefined}
					strokeWidth={p.stroke}
				/>
			))}
			{lines.map((p) => (
				<path
					d={p.d}
					fill={p.stroke ? "none" : paints.line}
					key={p.d}
					stroke={p.stroke ? paints.line : undefined}
					strokeWidth={p.stroke}
				/>
			))}
		</g>
	);
}
