"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useId, useState } from "react";
import type { PlusTierId } from "./plus-loyalty-model";
import { tierById } from "./plus-loyalty-model";

/**
 * The Titan+ loyalty crest: the Plus heart struck as a medal. Lower tiers are
 * plain metal; from Ruby up the heart is enamel in a gold setting. Gold adds a
 * laurel, Platinum and up add stars over the heart. Our own drawing.
 *
 * Under 28px the crest drops the laurel, stars and engraving so it still reads
 * as a heart in a name tag.
 */

interface Material {
	/** Face: light top, dark bottom. */
	face: [string, string];
	/** Engraving and laurel shade. */
	ink: string;
	/** Rim: light top, dark bottom. */
	rim: [string, string];
}

const STEEL: Material = {
	face: ["#a3acb5", "#3b434b"],
	ink: "#3d454d",
	rim: ["#d3d9de", "#565f68"],
};
const BRONZE: Material = {
	face: ["#d98c4f", "#6b3515"],
	ink: "#4a2410",
	rim: ["#f6c08f", "#87461d"],
};
const SILVER: Material = {
	face: ["#e9edf2", "#8b95a0"],
	ink: "#56606b",
	rim: ["#ffffff", "#98a2ad"],
};
const GOLD: Material = {
	face: ["#f6c653", "#93600a"],
	ink: "#6b4506",
	rim: ["#ffe7a1", "#a8730f"],
};
const PLATINUM: Material = {
	face: ["#e3e8ff", "#5f6aa3"],
	ink: "#38406e",
	rim: ["#f5f7ff", "#8790c4"],
};
const RUBY: Material = {
	face: ["#ff5876", "#7d0c27"],
	ink: "#4d0716",
	rim: GOLD.rim,
};
const OBSIDIAN: Material = {
	face: ["#4a4252", "#0b090e"],
	ink: "#000000",
	rim: GOLD.rim,
};
const TITAN: Material = {
	face: ["#ffffff", "#000000"], // unused: Titan's face is the 2026 band
	ink: "#2b1a3a",
	rim: GOLD.rim,
};

const MATERIALS: Record<PlusTierId, Material> = {
	bronze: BRONZE,
	gold: GOLD,
	obsidian: OBSIDIAN,
	platinum: PLATINUM,
	ruby: RUBY,
	silver: SILVER,
	steel: STEEL,
	titan: TITAN,
};

/** A tier's main colour, for tinting the panel around a crest. */
export const crestTint = (tier: PlusTierId): string =>
	tier === "titan" ? "oklch(0.878 0.138 202.9)" : MATERIALS[tier].face[0];

/** The 2026 accent, as SVG stops. First and last match so the drift loops. */
const BAND = [
	"oklch(0.831 0.139 72)",
	"oklch(0.699 0.226 351.9)",
	"oklch(0.674 0.289 320.6)",
	"oklch(0.649 0.189 276)",
	"oklch(0.878 0.138 202.9)",
	"oklch(0.896 0.184 152.9)",
	"oklch(0.938 0.2 122.8)",
	"oklch(0.831 0.139 72)",
];

/** Heart in a 64 box, point at the bottom (y 12 to 58). */
const HEART =
	"M32 58C14 46 6 36 6 26C6 18 12 12 20 12C25 12 29 15 32 19C35 15 39 12 44 12C52 12 58 18 58 26C58 36 50 46 32 58Z";

const STAR =
	"M0 -3.4L1 -1.05L3.25 -1.05L1.45 0.4L2.1 2.75L0 1.35L-2.1 2.75L-1.45 0.4L-3.25 -1.05L-1 -1.05Z";

/** Star centres over the heart, by star count. */
const STAR_XS: Record<number, number[]> = {
	0: [],
	1: [32],
	2: [27.5, 36.5],
	3: [23, 32, 41],
};

function useReducedMotion(): boolean {
	const [reduced, setReduced] = useState(true);
	useEffect(() => {
		const q = window.matchMedia("(prefers-reduced-motion: reduce)");
		const quiet = () => document.documentElement.hasAttribute("data-quiet");
		const update = () => setReduced(q.matches || quiet());
		update();
		q.addEventListener("change", update);
		return () => q.removeEventListener("change", update);
	}, []);
	return reduced;
}

function Laurel({ fill, ink }: { fill: string; ink: string }) {
	const leaves: { x: number; y: number; r: number }[] = [];
	for (let i = 0; i < 5; i += 1) {
		const deg = 104 + i * 15;
		const a = (deg * Math.PI) / 180;
		leaves.push({
			r: deg + 90 - 28,
			x: 32 + 27 * Math.cos(a),
			y: 31 + 27 * Math.sin(a),
		});
	}
	const branch = (
		<g>
			<path
				d="M30 59.5C18 57 8.5 48 5.6 36"
				fill="none"
				stroke={ink}
				strokeLinecap="round"
				strokeWidth="1"
			/>
			{leaves.map((l) => (
				<ellipse
					cx={l.x}
					cy={l.y}
					fill={fill}
					key={`${l.x}`}
					rx="4.4"
					ry="1.9"
					stroke={ink}
					strokeWidth="0.5"
					transform={`rotate(${l.r} ${l.x} ${l.y})`}
				/>
			))}
		</g>
	);
	return (
		<g>
			{branch}
			<g transform="translate(64 0) scale(-1 1)">{branch}</g>
		</g>
	);
}

/** Not reached yet: the heart pressed into the page, no metal. */
function LockedCrest({
	size,
	detailed,
	className,
	title,
}: {
	size: number;
	detailed: boolean;
	className?: string;
	title: string;
}) {
	return (
		<svg
			className={cn("text-foreground shrink-0", className)}
			height={size}
			role="img"
			viewBox="0 0 64 64"
			width={size}
		>
			<title>{title}</title>
			<path
				d={HEART}
				fill="currentColor"
				fillOpacity="0.06"
				stroke="currentColor"
				strokeDasharray={detailed ? "3 2.5" : undefined}
				strokeOpacity="0.35"
				strokeWidth="2"
			/>
			{detailed ? (
				<path
					d="M32 28v12M26 34h12"
					stroke="currentColor"
					strokeLinecap="round"
					strokeOpacity="0.3"
					strokeWidth="3"
				/>
			) : null}
		</svg>
	);
}

export function PlusCrest({
	tier,
	size = 32,
	paused = false,
	locked = false,
	className,
	title,
}: {
	tier: PlusTierId;
	size?: number;
	/** Lapsed: the tier is kept, the crest goes dull until they renew. */
	paused?: boolean;
	/** Not reached yet: a pressed outline of the crest. */
	locked?: boolean;
	className?: string;
	/** Accessible name; decorative when omitted. */
	title?: string;
}) {
	const uid = useId().replace(/:/gu, "");
	const reduced = useReducedMotion();
	const t = tierById(tier);
	const m = MATERIALS[tier];
	const detailed = size >= 28;
	const laurel = detailed && t.index >= 4;
	const stars = detailed ? Math.min(3, Math.max(0, t.index - 4)) : 0;
	const titan = tier === "titan";
	const id = (k: string) => `pc-${uid}-${k}`;

	if (locked) {
		return (
			<LockedCrest
				className={className}
				detailed={detailed}
				size={size}
				title={title ?? `${t.name} crest, locked`}
			/>
		);
	}

	const starXs = STAR_XS[stars] ?? [];

	return (
		<svg
			aria-hidden={title ? undefined : true}
			className={cn(
				"shrink-0",
				paused && "opacity-55 grayscale-[0.85]",
				className
			)}
			data-tier={tier}
			height={size}
			role="img"
			viewBox="0 0 64 64"
			width={size}
		>
			<title>{title ?? `Titan+ ${t.name} crest`}</title>
			<defs>
				<linearGradient id={id("rim")} x1="0" x2="0.35" y1="0" y2="1">
					<stop offset="0" stopColor={m.rim[0]} />
					<stop offset="1" stopColor={m.rim[1]} />
				</linearGradient>
				<linearGradient id={id("face")} x1="0.2" x2="0.6" y1="0" y2="1">
					<stop offset="0" stopColor={m.face[0]} />
					<stop offset="1" stopColor={m.face[1]} />
				</linearGradient>
				{titan ? (
					<linearGradient
						gradientTransform="translate(-90 0)"
						gradientUnits="userSpaceOnUse"
						id={id("band")}
						spreadMethod="repeat"
						x1="0"
						x2="160"
						y1="0"
						y2="40"
					>
						{BAND.map((c, i) => (
							<stop
								key={c + String(i)}
								offset={i / (BAND.length - 1)}
								style={{ stopColor: c }}
							/>
						))}
						{reduced ? null : (
							<animateTransform
								attributeName="gradientTransform"
								dur="36s"
								from="-90 0"
								repeatCount="indefinite"
								to="-250 -40"
								type="translate"
							/>
						)}
					</linearGradient>
				) : null}
				{titan ? (
					<radialGradient cx="0.5" cy="0.15" id={id("sheen")} r="0.75">
						<stop offset="0" stopColor="#fff" stopOpacity="0.32" />
						<stop offset="0.4" stopColor="#fff" stopOpacity="0.08" />
						<stop offset="0.58" stopColor="#fff" stopOpacity="0" />
					</radialGradient>
				) : null}
			</defs>

			{laurel ? <Laurel fill={`url(#${id("rim")})`} ink={m.ink} /> : null}

			{/* Rim */}
			<path
				d={HEART}
				fill={`url(#${id("rim")})`}
				stroke={m.ink}
				strokeOpacity="0.55"
				strokeWidth="1"
			/>
			{/* Face, set into the rim */}
			<g transform="translate(32 34) scale(0.74) translate(-32 -34)">
				<path
					d={HEART}
					fill={titan ? `url(#${id("band")})` : `url(#${id("face")})`}
					stroke={m.ink}
					strokeOpacity="0.6"
					strokeWidth="1.4"
				/>
				{titan ? <path d={HEART} fill={`url(#${id("sheen")})`} /> : null}
				{/* Light catching the upper left of the face */}
				<path
					d="M13 24C13.5 19 17 16 21 16"
					fill="none"
					stroke="#fff"
					strokeLinecap="round"
					strokeOpacity={detailed ? 0.55 : 0.35}
					strokeWidth="2.2"
				/>
			</g>

			{/* The plus, cut into the face */}
			{detailed ? (
				<g strokeLinecap="round" strokeWidth="3.6">
					<path
						d="M32 29.4v11.2M26.4 35h11.2"
						stroke="#fff"
						strokeOpacity="0.45"
						transform="translate(0 0.9)"
					/>
					<path
						d="M32 29.4v11.2M26.4 35h11.2"
						stroke={m.ink}
						strokeOpacity="0.85"
					/>
				</g>
			) : null}

			{stars > 0
				? starXs.map((x, i) => (
						<path
							d={STAR}
							fill={`url(#${id("rim")})`}
							key={x}
							stroke={m.ink}
							strokeLinejoin="round"
							strokeWidth="0.5"
							transform={`translate(${x} ${stars === 3 && i !== 1 ? 9.5 : 7.2}) scale(${stars === 3 && i !== 1 ? 0.95 : 1.15})`}
						/>
					))
				: null}
		</svg>
	);
}

/**
 * The Titan+ name tag with the crest in front, for chat, forum and profiles.
 * Without a tier it is the plain tag the site shows today.
 */
export function PlusTag({
	tier,
	paused = false,
	className,
}: {
	tier?: PlusTierId | null;
	paused?: boolean;
	className?: string;
}) {
	const t = tier ? tierById(tier) : null;
	return (
		<span
			className={cn(
				"bg-tint-strong text-muted-foreground inline-flex h-4 items-center gap-0.5 rounded pr-1 text-[10px] font-medium tracking-wide uppercase",
				t ? "pl-0.5" : "pl-1",
				className
			)}
			title={t ? `Titan+ ${t.name}${paused ? " (paused)" : ""}` : "Titan+"}
		>
			{t ? <PlusCrest paused={paused} size={13} tier={t.id} /> : null}
			Titan+
		</span>
	);
}
