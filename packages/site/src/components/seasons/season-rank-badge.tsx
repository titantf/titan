import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import {
	type SeasonLook,
	seasonDay,
	seasonPaintAt,
	seasonTitle,
	seasonYear,
} from "./season-look";
import {
	CX,
	CY,
	HollyTop,
	Laurel,
	MonthEmblem,
	polar,
	R,
	type Rim,
	rimPath,
	SnowCap,
	seasonRosette,
} from "./season-rank-art";
import { seasonTheme } from "./season-theme";

/**
 * The rank badge a top 100 player keeps from a season (#753): a struck medal
 * with the exact final place, the season's name around its enamel ring and
 * the season's own art. No two seasons look alike:
 *
 * - the ribbon and the enamel wear the season's spot on the 2026 gradient,
 * - the face is engraved with a rosette drawn from the season number,
 * - a small emblem for the month sits above the place,
 * - the ring reads the month and year on top and "Season n" below.
 *
 * The place picks the metal and the rim, following the reward tiers: the
 * Champion is Australium with a sunburst rim and a full laurel, then Gold
 * (top 3), Silver (top 10), Bronze (top 25), Steel (top 50) and Tin (top
 * 100), the same ladder as the season level metals.
 *
 * Players keep these for good, so the drawing must never change for a past
 * season: keep the rosette numbers and the emblems as they are, and add new
 * looks only behind new options.
 */

const SIZES = { sm: 48, md: 88, lg: 160, xl: 240 } as const;
export type SeasonRankBadgeSize = keyof typeof SIZES;

export type RankMetal =
	| "australium"
	| "gold"
	| "silver"
	| "bronze"
	| "steel"
	| "tin";

interface RankLook {
	laurels: number;
	metal: RankMetal;
	/** The reward tier's name. */
	name: string;
	rim: Rim;
}

/** The look of a final place: metal, rim and laurel by reward tier. */
export function rankLook(rank: number): RankLook {
	if (rank <= 1) {
		return { laurels: 9, metal: "australium", name: "Champion", rim: "burst" };
	}
	if (rank <= 3) {
		return { laurels: 8, metal: "gold", name: "Top 3", rim: "star" };
	}
	if (rank <= 10) {
		return { laurels: 6, metal: "silver", name: "Top 10", rim: "scallop" };
	}
	if (rank <= 25) {
		return { laurels: 4, metal: "bronze", name: "Top 25", rim: "petal" };
	}
	if (rank <= 50) {
		return { laurels: 0, metal: "steel", name: "Top 50", rim: "milled" };
	}
	return { laurels: 0, metal: "tin", name: "Top 100", rim: "beaded" };
}

/** Light, middle and dark of each metal, the ink struck into it and its edge. */
export const RANK_METAL_LOOKS: Record<
	RankMetal,
	{ edge: string; hi: string; ink: string; lo: string; mid: string }
> = {
	australium: {
		edge: "#3a1c04",
		hi: "#fff6c9",
		ink: "#4a2303",
		lo: "#c25e0c",
		mid: "#ffbf3a",
	},
	bronze: {
		edge: "#2e1707",
		hi: "#f8c79a",
		ink: "#3a1d08",
		lo: "#844b22",
		mid: "#c97f42",
	},
	gold: {
		edge: "#3d2805",
		hi: "#fff3b8",
		ink: "#523506",
		lo: "#b9811a",
		mid: "#f3c14b",
	},
	silver: {
		edge: "#232a33",
		hi: "#ffffff",
		ink: "#28303a",
		lo: "#8a96a2",
		mid: "#d3dae1",
	},
	steel: {
		edge: "#151a20",
		hi: "#e6ebf0",
		ink: "#161b22",
		lo: "#4b5562",
		mid: "#93a0ad",
	},
	tin: {
		edge: "#2a2722",
		hi: "#f4f1ea",
		ink: "#2f2c26",
		lo: "#7a7468",
		mid: "#bdb7ab",
	},
};

const METALS = RANK_METAL_LOOKS;

const oklch = ([l, c, h]: readonly [number, number, number], dl = 0) =>
	`oklch(${Math.min(0.97, Math.max(0.12, l + dl)).toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;

/* ---------------------------------- badge ---------------------------------- */

/** The place's type size by its length: "#1", "#37", then "#100". */
const PLACE_SIZES: Record<number, number> = { 2: 40, 3: 34 };

export interface SeasonRankBadgeProps {
	className?: string;
	/** The final place, 1 to 100 (ties share a place). */
	rank: number;
	/** The id of a `SeasonRosette` on the page, for many badges of one season. */
	rosette?: string;
	season: Pick<SeasonLook, "name" | "number" | "startsAt">;
	size?: SeasonRankBadgeSize;
}

/** Words for screen readers and captions: "#37 in Season 12, December 2026". */
export function seasonRankLabel(
	rank: number,
	season: Pick<SeasonLook, "name" | "number" | "startsAt">
): string {
	const title = seasonTitle(season);
	const year = seasonYear(season);
	return `#${rank} in Season ${season.number}, ${title}${year && !title.includes(year) ? ` ${year}` : ""}`;
}

/**
 * A season's engraving, 10 KB of curves, drawn once for all the badges of that
 * season on a page: they take its `id` as their `rosette`. It shows nothing.
 */
export function SeasonRosette({ id, season }: { id: string; season: number }) {
	return (
		<svg aria-hidden="true" className="absolute" height="0" width="0">
			<defs>
				<path d={seasonRosette(season)} id={id} />
			</defs>
		</svg>
	);
}

export function SeasonRankBadge({
	rank,
	rosette,
	season,
	size = "md",
	className,
}: SeasonRankBadgeProps) {
	const look = rankLook(rank);
	// The metal and season ride in the ids too, so two badges that end up with
	// the same React id (separate roots, static renders) still share only
	// identical paint.
	const id = `srb${useId().replace(/[^a-zA-Z0-9_-]/g, "")}-${look.metal}-${season.number}`;
	const metal = METALS[look.metal];
	const paint = seasonPaintAt(season);
	const month = seasonDay(season).getUTCMonth();
	const xmas = seasonTheme(season).motif === "xmas";
	const small = size === "sm";
	const title = seasonTitle(season);
	const year = seasonYear(season);
	const top = (
		year && !title.includes(year) ? `${title} ${year}` : title
	).toUpperCase();
	const place = `#${rank}`;
	const placeSize = PLACE_SIZES[place.length] ?? 27;
	const ref = (name: string) => `url(#${id}-${name})`;
	// The top arc reads left to right over the face; the bottom one under it.
	const topArc = `M${polar(50, 196).join(" ")}A50 50 0 0 1 ${polar(50, 344).join(" ")}`;
	const bottomArc = `M${polar(58, 160).join(" ")}A58 58 0 0 0 ${polar(58, 20).join(" ")}`;
	const engraving = rosette ? (
		<use href={`#${rosette}`} />
	) : (
		<path d={seasonRosette(season.number)} />
	);
	const ringText = {
		fill: "#ffffff",
		fontFamily: "var(--font-display)",
		fontSize: 10.5,
		fontWeight: 800,
		letterSpacing: 1.4,
		paintOrder: "stroke" as const,
		stroke: "rgb(0 0 0 / 0.38)",
		strokeWidth: 2.4,
	};
	return (
		<svg
			aria-label={seasonRankLabel(rank, season)}
			className={cn("inline-block shrink-0", className)}
			data-metal={look.metal}
			height={Math.round(SIZES[size] * 1.2)}
			role="img"
			style={{
				filter: `drop-shadow(0 ${SIZES[size] * 0.04}px ${SIZES[size] * 0.06}px rgb(0 0 0 / 0.35))`,
			}}
			viewBox="0 0 200 240"
			width={SIZES[size]}
		>
			<defs>
				<linearGradient id={`${id}-metal`} x1="0.2" x2="0.8" y1="0" y2="1">
					<stop offset="0" stopColor={metal.hi} />
					<stop offset="0.48" stopColor={metal.mid} />
					<stop offset="1" stopColor={metal.lo} />
				</linearGradient>
				<linearGradient id={`${id}-face`} x1="0.15" x2="0.85" y1="0" y2="1">
					<stop offset="0" stopColor={metal.hi} />
					<stop offset="0.6" stopColor={metal.mid} />
					<stop offset="1" stopColor={metal.lo} />
				</linearGradient>
				<linearGradient id={`${id}-ribbon`} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor={oklch(paint.before, -0.08)} />
					<stop offset="0.5" stopColor={oklch(paint.at, 0.02)} />
					<stop offset="1" stopColor={oklch(paint.after, -0.08)} />
				</linearGradient>
				<radialGradient cx="0.38" cy="0.22" id={`${id}-enamel`} r="0.9">
					<stop offset="0" stopColor={oklch(paint.at, 0.06)} />
					<stop offset="0.55" stopColor={oklch(paint.at, -0.08)} />
					<stop offset="1" stopColor={oklch(paint.after, -0.26)} />
				</radialGradient>
				<radialGradient id={`${id}-glow`}>
					<stop offset="0" stopColor={oklch(paint.at)} stopOpacity="0.7" />
					<stop offset="1" stopColor={oklch(paint.at)} stopOpacity="0" />
				</radialGradient>
				<clipPath id={`${id}-faceclip`}>
					<circle cx={CX} cy={CY} r="43" />
				</clipPath>
				<path d={topArc} id={`${id}-top`} />
				<path d={bottomArc} id={`${id}-bottom`} />
			</defs>

			{look.metal === "australium" ? (
				<circle cx={CX} cy={CY - 6} fill={ref("glow")} r="100" />
			) : null}

			{/* The ribbon it hangs from, striped in the season's colours. */}
			<g>
				<path
					d="M64 0H136V96L100 116L64 96Z"
					fill={ref("ribbon")}
					stroke="rgb(0 0 0 / 0.45)"
					strokeWidth={2}
				/>
				<path d="M75 0h6v100h-6ZM119 0h6v100h-6Z" fill="rgb(0 0 0 / 0.26)" />
				<path d="M98 0h4v110h-4Z" fill="rgb(255 255 255 / 0.45)" />
			</g>

			{look.laurels > 0 ? (
				<>
					<Laurel edge={metal.edge} fill={metal.mid} leaves={look.laurels} />
					<g transform="translate(200 0) scale(-1 1)">
						<Laurel edge={metal.edge} fill={metal.mid} leaves={look.laurels} />
					</g>
				</>
			) : null}

			{/* Rim, channel, enamel ring and face. */}
			<path
				d={rimPath(look.rim)}
				fill={ref("metal")}
				stroke={metal.edge}
				strokeLinejoin="round"
				strokeWidth={3}
			/>
			{look.rim === "beaded"
				? Array.from({ length: 40 }, (_, i) => {
						const [x, y] = polar(R - 5, i * 9);
						return (
							<circle
								cx={x}
								cy={y}
								fill={metal.lo}
								key={x * 1000 + y}
								r="1.7"
							/>
						);
					})
				: null}
			<circle cx={CX} cy={CY} fill={metal.lo} r={R - 10} />
			<circle
				cx={CX}
				cy={CY}
				fill={ref("enamel")}
				r={R - 13}
				stroke={metal.edge}
				strokeWidth={2}
			/>
			<circle
				cx={CX}
				cy={CY}
				fill={ref("face")}
				r="45"
				stroke={metal.edge}
				strokeWidth={2.5}
			/>
			{small ? null : (
				<g
					clipPath={ref("faceclip")}
					fill="none"
					stroke={metal.ink}
					strokeOpacity={0.2}
					strokeWidth={0.6}
				>
					{engraving}
				</g>
			)}
			{/* The light on the top of the face. */}
			<path
				d={`M${polar(41, 200).join(" ")}A41 41 0 0 1 ${polar(41, 340).join(" ")}`}
				fill="none"
				stroke="rgb(255 255 255 / 0.55)"
				strokeLinecap="round"
				strokeWidth={2}
			/>

			{small ? null : (
				<>
					<text {...ringText} textAnchor="middle">
						<textPath href={`#${id}-top`} startOffset="50%">
							{top}
						</textPath>
					</text>
					<text {...ringText} textAnchor="middle">
						<textPath href={`#${id}-bottom`} startOffset="50%">
							{`SEASON ${season.number}`}
						</textPath>
					</text>
					{[0, 180].map((deg) => {
						const [x, y] = polar(R - 13 + 6.5, deg);
						return (
							<path
								d={`M${x} ${y - 4}L${x + 3} ${y}L${x} ${y + 4}L${x - 3} ${y}Z`}
								fill={metal.hi}
								key={deg}
								stroke={metal.edge}
								strokeWidth={0.8}
							/>
						);
					})}
					<g transform={`translate(${CX} ${CY - 27}) scale(0.62)`}>
						<MonthEmblem ink={metal.ink} month={month} />
					</g>
				</>
			)}

			{/* The place, struck into the face. */}
			<text
				dominantBaseline="central"
				fill={metal.hi}
				fontFamily="var(--font-display)"
				fontSize={small ? placeSize * 1.15 : placeSize}
				fontWeight={800}
				letterSpacing={-0.5}
				textAnchor="middle"
				x={CX}
				y={CY + (small ? 1.5 : 6.5)}
			>
				{place}
			</text>
			<text
				dominantBaseline="central"
				fill={metal.ink}
				fontFamily="var(--font-display)"
				fontSize={small ? placeSize * 1.15 : placeSize}
				fontWeight={800}
				letterSpacing={-0.5}
				textAnchor="middle"
				x={CX}
				y={CY + (small ? 0 : 5)}
			>
				{place}
			</text>

			{xmas ? (
				<>
					<SnowCap />
					<HollyTop />
				</>
			) : null}
		</svg>
	);
}
