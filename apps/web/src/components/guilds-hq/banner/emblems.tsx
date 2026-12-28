import { EMBLEM_ART, isEmblem } from "@hype/contracts/guild-emblem-art";

import type { GuildEmblem } from "../types";
import type { BannerPaints } from "./banner-model";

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
