"use client";

import { cn } from "@hype/ui/lib/utils";
import { useId } from "react";

import { MarkShapes } from "@/components/site/logo";
import { MARK_VIEW_BOX } from "@/lib/brand-mark";

/*
 * Legacy medals: one for each Titan a player was on.
 * The Titan sword is struck into the face of a hanging medal.
 *
 *  - Titan 3 (this site): platinum, violet enamel, a violet ribbon with three
 *    pale stripes, and "Titan 3" on the clasp (#1430).
 *  - Titan 2 (2nd Gen): gold, Titan navy enamel, a blue ribbon with two gold
 *    stripes (one per generation), the year they enlisted on the clasp.
 *  - Titan 1 (1st Gen): weathered bronze with verdigris enamel, a crimson
 *    ribbon with one stripe; Titan 2 kept no date for them, so the clasp
 *    reads "Titan 1". They came over to Titan 2 too, so they also wear its
 *    medal, whose clasp then reads "Titan 2" (#1331).
 *
 * A laurel closes round the sword's blade. A shine runs across the face now
 * and then (level-badges.css, off with reduced motion). The art is the same
 * in light and dark: a medal is its own object, not page chrome.
 */

export type LegacyGeneration = 1 | 2 | 3;

interface MedalLook {
	enamel: [string, string];
	metal: { dark: string; light: string; shine: string };
	ribbon: { base: string; fold: string; stripe: string };
	sword: string;
}

const LOOK: Record<LegacyGeneration, MedalLook> = {
	1: {
		enamel: ["oklch(0.42 0.06 175)", "oklch(0.26 0.04 185)"],
		metal: {
			dark: "oklch(0.45 0.08 42)",
			light: "oklch(0.72 0.1 55)",
			shine: "oklch(0.88 0.07 72)",
		},
		ribbon: {
			base: "oklch(0.5 0.17 25)",
			fold: "oklch(0.38 0.14 22)",
			stripe: "oklch(0.92 0.04 85)",
		},
		sword: "oklch(0.86 0.08 68)",
	},
	2: {
		enamel: ["oklch(0.42 0.12 262)", "oklch(0.24 0.07 266)"],
		metal: {
			dark: "oklch(0.58 0.12 66)",
			light: "oklch(0.85 0.14 86)",
			shine: "oklch(0.97 0.07 96)",
		},
		ribbon: {
			base: "oklch(0.55 0.16 256)",
			fold: "oklch(0.42 0.14 262)",
			stripe: "oklch(0.86 0.14 84)",
		},
		sword: "oklch(0.93 0.1 90)",
	},
	3: {
		enamel: ["oklch(0.43 0.15 300)", "oklch(0.24 0.09 295)"],
		metal: {
			dark: "oklch(0.52 0.03 285)",
			light: "oklch(0.87 0.02 270)",
			shine: "oklch(0.98 0.012 220)",
		},
		ribbon: {
			base: "oklch(0.5 0.19 300)",
			fold: "oklch(0.37 0.15 297)",
			stripe: "oklch(0.92 0.08 185)",
		},
		sword: "oklch(0.96 0.02 220)",
	},
};

const CX = 32;
const CY = 60;

/** A scalloped rim of `points` lobes around the medal's centre. */
function rim(points: number, outer: number, inner: number): string {
	const out: string[] = [];
	for (let i = 0; i < points * 2; i += 1) {
		const r = i % 2 === 0 ? outer : inner;
		const a = (Math.PI * i) / points - Math.PI / 2;
		out.push(
			`${i === 0 ? "M" : "L"}${(CX + r * Math.cos(a)).toFixed(2)} ${(CY + r * Math.sin(a)).toFixed(2)}`
		);
	}
	return `${out.join("")}Z`;
}
const RIM = rim(24, 22, 20.6);

/** Laurel leaves on both sides, rising from the foot of the disc. */
const LEAVES = Array.from({ length: 6 }, (_, i) => {
	const deg = 100 + i * 17;
	const a = (deg * Math.PI) / 180;
	return {
		deg,
		x: Number((CX + 13.6 * Math.cos(a)).toFixed(2)),
		y: Number((CY + 13.6 * Math.sin(a)).toFixed(2)),
	};
});

/** The ribbon, folded down the middle, tapering into the clasp. */
const RIBBON_LEFT = "M15 0H32V36H19Z";
const RIBBON_RIGHT = "M32 0H49L45 36H32Z";

const STRIPES: Record<LegacyGeneration, number[]> = {
	1: [30.5],
	2: [27, 34],
	3: [22.5, 30.5, 38.5],
};

export function legacyLabel(generation: LegacyGeneration, at: string | null) {
	const year = at ? new Date(at).getUTCFullYear() : null;
	const titan =
		generation === 3 ? "Titan 3 medal" : `Titan ${generation} Legacy Medal`;
	return year ? `${titan}, enlisted ${year}` : titan;
}

/**
 * The medal on a filled plaque with its name, for the profile header. The
 * medal says what it is on its own only to people who know it; the plaque
 * tells everyone else.
 */
export function LegacyPlaque({
	generation,
	at,
	className,
}: {
	generation: LegacyGeneration;
	at: string | null;
	className?: string;
}) {
	const year = at ? new Date(at).getUTCFullYear() : null;
	const line =
		generation === 2 && year
			? `Enlisted ${year}, before Titan 3`
			: "Here since the very first Titan";
	return (
		<div
			className={cn(
				"flex h-10 items-center gap-2 rounded-xl bg-tint-strong pr-3.5 pl-2",
				className
			)}
		>
			{/* 40px tall, so in the profile header it ends at the banner's edge. */}
			<LegacyMedal at={at} generation={generation} size={36} />
			<div className="min-w-0 leading-tight">
				<p className="font-display font-extrabold text-[13px] uppercase tracking-wide">
					Titan {generation} Legacy
				</p>
				<p className="text-[11px] text-muted-foreground">{line}</p>
			</div>
		</div>
	);
}

function Laurel({ fill }: { fill: string }) {
	const side = LEAVES.map((leaf) => (
		<ellipse
			cx={leaf.x}
			cy={leaf.y}
			fill={fill}
			key={leaf.deg}
			rx={1.1}
			ry={2.6}
			transform={`rotate(${leaf.deg} ${leaf.x} ${leaf.y})`}
		/>
	));
	return (
		<>
			<g>{side}</g>
			<g transform={`translate(${CX * 2} 0) scale(-1 1)`}>{side}</g>
		</>
	);
}

/** One legacy medal. `size` is its height in px. */
export function LegacyMedal({
	generation,
	at,
	size = 48,
	className,
}: {
	generation: LegacyGeneration;
	/** When they enlisted (ISO), on the Titan 2 clasp; the others have none. */
	at: string | null;
	size?: number;
	className?: string;
}) {
	const id = `lm${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
	const look = LOOK[generation];
	const { metal, ribbon } = look;
	const year = at ? new Date(at).getUTCFullYear() : null;
	// A Titan 1 player's Titan 2 medal has no join year (#1331): its clasp
	// names the generation, as the Titan 1 medal's does.
	const clasp = generation === 2 && year ? String(year) : `TITAN ${generation}`;
	const label = legacyLabel(generation, at);
	// The sword is about a quarter of the medal's height: the heaviest cut
	// below 64px, the small cut up to about 200px.
	const swordCut = size < 64 ? { tiny: true } : { small: size < 200 };
	return (
		<svg
			aria-label={label}
			className={cn(
				"legacy-medal inline-block shrink-0 overflow-visible drop-shadow-[0_1px_1.5px_rgb(0_0_0/0.3)]",
				className
			)}
			height={size}
			role="img"
			viewBox="0 0 64 84"
			width={(size * 64) / 84}
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>{label}</title>
			<defs>
				<linearGradient id={`${id}-m`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={metal.shine} />
					<stop offset=".45" stopColor={metal.light} />
					<stop offset="1" stopColor={metal.dark} />
				</linearGradient>
				<radialGradient cx=".5" cy=".3" id={`${id}-e`} r=".8">
					<stop offset="0" stopColor={look.enamel[0]} />
					<stop offset="1" stopColor={look.enamel[1]} />
				</radialGradient>
				<linearGradient id={`${id}-s`} x1="0" x2="1" y1="0" y2="0">
					<stop offset="0" stopColor="white" stopOpacity={0} />
					<stop offset=".5" stopColor="white" stopOpacity={0.55} />
					<stop offset="1" stopColor="white" stopOpacity={0} />
				</linearGradient>
				<clipPath id={`${id}-c`}>
					<path d={RIM} />
				</clipPath>
			</defs>

			{/* Ribbon */}
			<path d={RIBBON_LEFT} fill={ribbon.base} />
			<path d={RIBBON_RIGHT} fill={ribbon.fold} />
			{STRIPES[generation].map((x) => (
				<path
					d={`M${x} 0h3v36h-3z`}
					fill={ribbon.stripe}
					key={x}
					opacity={0.92}
				/>
			))}

			{/* Clasp with the year */}
			<rect fill={`url(#${id}-m)`} height={8} rx={2} width={34} x={15} y={31} />
			<text
				fill={metal.dark}
				fontFamily="var(--font-display), system-ui, sans-serif"
				fontSize={5.6}
				fontWeight={800}
				letterSpacing={0.5}
				textAnchor="middle"
				x={32}
				y={37.1}
			>
				{clasp}
			</text>
			<rect fill={metal.dark} height={3} width={4} x={30} y={39} />

			{/* Medal */}
			<path d={RIM} fill={`url(#${id}-m)`} />
			<circle cx={CX} cy={CY} fill={`url(#${id}-e)`} r={17.2} />
			<circle
				cx={CX}
				cy={CY}
				fill="none"
				r={15.6}
				stroke={metal.light}
				strokeOpacity={0.55}
				strokeWidth={0.7}
			/>
			<Laurel fill={metal.light} />
			<svg
				aria-hidden="true"
				color={look.sword}
				height={21}
				viewBox={MARK_VIEW_BOX}
				width={(21 * 740) / 1008}
				x={CX - (21 * 740) / 1008 / 2}
				y={CY - 11.5}
			>
				<MarkShapes {...swordCut} />
			</svg>

			{/* Shine */}
			<g clipPath={`url(#${id}-c)`}>
				<rect
					className="legacy-medal-shine"
					fill={`url(#${id}-s)`}
					height={48}
					width={14}
					x={10}
					y={36}
				/>
			</g>
		</svg>
	);
}
