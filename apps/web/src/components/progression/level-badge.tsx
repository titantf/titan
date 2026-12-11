"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { useId } from "react";
import type { CareerRank, CollectorKind, SeasonRim } from "./level-badge-model";
import {
	careerLabel,
	careerRank,
	collectorLabel,
	seasonLabel,
	seasonRank,
	tierNumeral,
} from "./level-badge-model";

/*
 * Our own level badges (level-badges.css for colours that follow the season
 * and the slow drift of the top rims).
 *
 *  - Career, grades: a shield in the grade's colour. Tiers II to VIII grow
 *    wings (one pair per two tiers), carry the tier numeral on a ribbon, and
 *    tier VIII wears a small crown.
 *  - Career, prestige: a starburst medal in the metal, its stars on the disc.
 *    The very top step (Diamond, five stars) has a rim in the 2026 colours.
 *  - Season: a rounded card in the season's colours. Its rim turns bronze,
 *    silver and gold at the milestones and the 2026 colours from level 50;
 *    season prestige stars sit along its foot.
 *
 * Every badge shares one box, so career and season badges line up. The
 * number is in the display font; a chip (LevelChip) puts it beside a small
 * badge where the badge is too small to hold it.
 */

const VIEW_BOX = "-8 -6 64 62";

/** Light and dark stop of each grade (our palette, not the game's). */
const GRADE_COLORS: [string, string][] = [
	["oklch(0.7 0.04 250)", "oklch(0.44 0.05 255)"], // Civilian: slate
	["oklch(0.76 0.11 192)", "oklch(0.47 0.09 205)"], // Freelance: teal
	["oklch(0.68 0.16 252)", "oklch(0.42 0.16 262)"], // Mercenary: blue
	["oklch(0.66 0.2 296)", "oklch(0.4 0.18 292)"], // Commando: violet
	["oklch(0.68 0.23 340)", "oklch(0.42 0.18 345)"], // Assassin: magenta
	["oklch(0.74 0.19 48)", "oklch(0.5 0.19 30)"], // Elite: ember
];

const METAL_COLORS: [string, string, string][] = [
	// light, dark, shine
	["oklch(0.72 0.12 58)", "oklch(0.45 0.09 45)", "oklch(0.88 0.08 70)"],
	["oklch(0.88 0.01 250)", "oklch(0.58 0.02 250)", "oklch(0.98 0 0)"],
	["oklch(0.88 0.15 90)", "oklch(0.6 0.13 70)", "oklch(0.97 0.08 100)"],
	["oklch(0.9 0.04 195)", "oklch(0.6 0.06 215)", "oklch(0.98 0.03 190)"],
	["oklch(0.92 0.07 225)", "oklch(0.62 0.14 255)", "oklch(0.99 0.02 220)"],
];

const RIM_COLORS: Record<Exclude<SeasonRim, "plain" | "spectrum">, string[]> = {
	bronze: METAL_COLORS[0] as string[],
	gold: METAL_COLORS[2] as string[],
	silver: METAL_COLORS[1] as string[],
};

/** The 2026 accent stops, looped so a drifting strip never shows an edge. */
const SPECTRUM = [
	"oklch(0.831 0.139 72)",
	"oklch(0.699 0.226 351.9)",
	"oklch(0.674 0.289 320.6)",
	"oklch(0.649 0.189 276)",
	"oklch(0.878 0.138 202.9)",
	"oklch(0.896 0.184 152.9)",
	"oklch(0.938 0.2 122.8)",
	"oklch(0.831 0.139 72)",
];

const SHIELD =
	"M24 2L44 10.5V27C44 38.5 35.5 45.5 24 50C12.5 45.5 4 38.5 4 27V10.5Z";
const FEATHER = "M0 0C-6-1-11-5-13-11C-8-9-3-5 0 0Z";
const CROWN = "M16 3L18-4L21.5 1L24-5L26.5 1L30-4L32 3Z";
const RIBBON = "M8 41H40L37.5 45.5L40 50H8L10.5 45.5Z";
const TAILS =
	"M14 40L9 55L14.5 52L18 56L22 43ZM34 40L39 55L33.5 52L30 56L26 43Z";
const CARD =
	"M16 3H32A11 11 0 0 1 43 14V38A11 11 0 0 1 32 49H16A11 11 0 0 1 5 38V14A11 11 0 0 1 16 3Z";
const CARD_INNER =
	"M16.5 6.5H31.5A8 8 0 0 1 39.5 14.5V37.5A8 8 0 0 1 31.5 45.5H16.5A8 8 0 0 1 8.5 37.5V14.5A8 8 0 0 1 16.5 6.5Z";

const SPECTRUM_STOPS = SPECTRUM.map((color, i) => ({
	color,
	offset: i / (SPECTRUM.length - 1),
}));

/** Wing feathers, one per pair of tiers past I, fanning upward (odd: dark). */
const FEATHER_ANGLES = [-9, 8, 25, 42];

/** A starburst of `points` points around (24, 26). */
function rosette(points: number, outer: number, inner: number): string {
	const out: string[] = [];
	for (let i = 0; i < points * 2; i += 1) {
		const r = i % 2 === 0 ? outer : inner;
		const a = (Math.PI * i) / points - Math.PI / 2;
		out.push(
			`${i === 0 ? "M" : "L"}${(24 + r * Math.cos(a)).toFixed(2)} ${(26 + r * Math.sin(a)).toFixed(2)}`
		);
	}
	return `${out.join("")}Z`;
}
const ROSETTE = rosette(16, 25, 21.5);

function star(cx: number, cy: number, r: number): string {
	const out: string[] = [];
	for (let i = 0; i < 10; i += 1) {
		const rr = i % 2 === 0 ? r : r * 0.45;
		const a = (Math.PI * i) / 5 - Math.PI / 2;
		out.push(
			`${i === 0 ? "M" : "L"}${(cx + rr * Math.cos(a)).toFixed(2)} ${(cy + rr * Math.sin(a)).toFixed(2)}`
		);
	}
	return `${out.join("")}Z`;
}

function Stars({
	count,
	y,
	r,
	gap,
	fill,
}: {
	count: number;
	y: number;
	r: number;
	gap: number;
	fill: string;
}) {
	const left = 24 - ((count - 1) * gap) / 2;
	return (
		<path
			d={Array.from({ length: count }, (_, i) =>
				star(left + i * gap, y, r)
			).join("")}
			fill={fill}
		/>
	);
}

const numberSize = (level: number) => {
	const digits = String(level).length;
	if (digits <= 2) {
		return 17;
	}
	return digits === 3 ? 14 : 11.5;
};

function LevelNumber({
	level,
	y,
	outline,
}: {
	level: number;
	y: number;
	outline: string;
}) {
	return (
		<text
			fill="white"
			fontFamily="var(--font-display), system-ui, sans-serif"
			fontSize={numberSize(level)}
			fontWeight={800}
			letterSpacing={-0.3}
			paintOrder="stroke"
			stroke={outline}
			strokeLinejoin="round"
			strokeWidth={2.4}
			textAnchor="middle"
			x={24}
			y={y}
		>
			{level}
		</text>
	);
}

/** A strip of the 2026 colours, drifting slowly, clipped to `clip`. */
function SpectrumStrip({ id, clip }: { id: string; clip: string }) {
	return (
		<>
			<defs>
				<linearGradient id={`${id}-spec`} x1="0" x2="1" y1="0" y2="0">
					{SPECTRUM_STOPS.map((s) => (
						<stop key={s.offset} offset={s.offset} stopColor={s.color} />
					))}
				</linearGradient>
				<clipPath id={`${id}-clip`}>
					<path clipRule="evenodd" d={clip} fillRule="evenodd" />
				</clipPath>
			</defs>
			<g clipPath={`url(#${id}-clip)`}>
				<rect
					className="level-badge-drift"
					fill={`url(#${id}-spec)`}
					height={62}
					width={256}
					x={-8}
					y={-6}
				/>
			</g>
		</>
	);
}

function CareerShield({
	id,
	level,
	rank,
	showNumber,
}: {
	id: string;
	level: number;
	rank: Extract<CareerRank, { kind: "grade" }>;
	showNumber: boolean;
}) {
	const [light, dark] = GRADE_COLORS[rank.grade] ?? GRADE_COLORS[0];
	const wings = Math.ceil((rank.tier - 1) / 2);
	const feathers = FEATHER_ANGLES.slice(0, wings).map((angle) => (
		<path
			d={FEATHER}
			fill={angle % 2 === 0 ? light : dark}
			key={angle}
			transform={`translate(6 30) rotate(${angle})`}
		/>
	));
	return (
		<>
			<defs>
				<linearGradient id={`${id}-g`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</linearGradient>
			</defs>
			{wings > 0 ? (
				<>
					<g>{feathers}</g>
					<g transform="translate(48 0) scale(-1 1)">{feathers}</g>
				</>
			) : null}
			<path d={SHIELD} fill={`url(#${id}-g)`} />
			<path
				d={SHIELD}
				fill="none"
				stroke="white"
				strokeOpacity={0.35}
				strokeWidth={1.4}
				transform="translate(24 27) scale(.82) translate(-24 -27)"
			/>
			<path
				d="M8 12.5L24 5.5L40 12.5V18C31 14 17 14 8 18Z"
				fill="white"
				opacity={0.16}
			/>
			{rank.tier === 8 ? (
				<path
					d={CROWN}
					fill="oklch(0.88 0.15 90)"
					stroke={dark}
					strokeWidth={0.8}
				/>
			) : null}
			{showNumber ? (
				<LevelNumber level={level} outline={dark} y={30.5} />
			) : null}
			{rank.tier >= 2 && showNumber ? (
				<>
					<path d={RIBBON} fill={dark} stroke={light} strokeWidth={0.8} />
					<text
						fill="white"
						fontFamily="var(--font-display), system-ui, sans-serif"
						fontSize={6.6}
						fontWeight={800}
						letterSpacing={0.6}
						textAnchor="middle"
						x={24}
						y={48}
					>
						{tierNumeral(rank.tier)}
					</text>
				</>
			) : null}
		</>
	);
}

function PrestigeMedal({
	id,
	level,
	rank,
	showNumber,
}: {
	id: string;
	level: number;
	rank: Extract<CareerRank, { kind: "prestige" }>;
	showNumber: boolean;
}) {
	const [light, dark, shine] = METAL_COLORS[rank.metal] ?? METAL_COLORS[0];
	const diamond = rank.metal === 4;
	return (
		<>
			<defs>
				<linearGradient id={`${id}-m`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={shine} />
					<stop offset=".45" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</linearGradient>
				<radialGradient cx=".5" cy=".35" id={`${id}-d`} r=".75">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</radialGradient>
			</defs>
			<path d={TAILS} fill={dark} />
			<path d={ROSETTE} fill={`url(#${id}-m)`} />
			{rank.top ? (
				<SpectrumStrip clip={`${ROSETTE}M24 9A17 17 0 1 0 24.01 9Z`} id={id} />
			) : null}
			<circle cx={24} cy={26} fill={`url(#${id}-d)`} r={17} />
			<circle
				cx={24}
				cy={26}
				fill="none"
				r={15}
				stroke="white"
				strokeOpacity={0.4}
				strokeWidth={1}
			/>
			{diamond ? (
				<path
					d="M13 22L24 12L35 22L24 41ZM13 22H35M19 22L24 12L29 22L24 41Z"
					fill="none"
					stroke="white"
					strokeOpacity={0.28}
					strokeWidth={0.7}
				/>
			) : null}
			<Stars
				count={rank.stars}
				fill={diamond ? "white" : shine}
				gap={5.4}
				r={2.6}
				y={showNumber ? 16.5 : 26}
			/>
			{showNumber ? <LevelNumber level={level} outline={dark} y={35} /> : null}
		</>
	);
}

function SeasonCard({
	id,
	level,
	showNumber,
}: {
	id: string;
	level: number;
	showNumber: boolean;
}) {
	const { rim, stars } = seasonRank(level);
	let rimArt: ReactNode = (
		<path
			d={CARD_INNER}
			fill="none"
			stroke="white"
			strokeOpacity={0.3}
			strokeWidth={1.2}
		/>
	);
	if (rim === "spectrum") {
		rimArt = <SpectrumStrip clip={`${CARD}${CARD_INNER}`} id={id} />;
	} else if (rim !== "plain") {
		const [light, dark, shine] = RIM_COLORS[rim];
		rimArt = (
			<>
				<defs>
					<linearGradient id={`${id}-r`} x1="0" x2="1" y1="0" y2="1">
						<stop offset="0" stopColor={shine} />
						<stop offset=".5" stopColor={light} />
						<stop offset="1" stopColor={dark} />
					</linearGradient>
				</defs>
				<path
					clipRule="evenodd"
					d={`${CARD}${CARD_INNER}`}
					fill={`url(#${id}-r)`}
					fillRule="evenodd"
				/>
			</>
		);
	}
	return (
		<>
			<defs>
				<linearGradient id={`${id}-s`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" style={{ stopColor: "var(--level-season-a)" }} />
					<stop offset="1" style={{ stopColor: "var(--level-season-b)" }} />
				</linearGradient>
			</defs>
			<path d={CARD} fill={`url(#${id}-s)`} />
			<path
				d="M9 14.5A8 8 0 0 1 17 6.5H31A8 8 0 0 1 39 14.5V19C30 15 18 15 9 19Z"
				fill="white"
				opacity={0.14}
			/>
			{rimArt}
			{showNumber ? (
				<LevelNumber
					level={level}
					outline="var(--level-season-b)"
					y={stars > 0 ? 29 : 31}
				/>
			) : null}
			{stars > 0 ? (
				<Stars
					count={stars}
					fill="oklch(0.95 0.08 95)"
					gap={5}
					r={2.3}
					y={showNumber ? 39.5 : 26}
				/>
			) : null}
		</>
	);
}

/** Collector rank colours (light, dark), our own: stone to ruby. */
const COLLECTOR_COLORS: [string, string][] = [
	["oklch(0.74 0.02 80)", "oklch(0.48 0.02 70)"], // Rookie: stone
	["oklch(0.74 0.12 55)", "oklch(0.46 0.1 45)"], // Picker: copper
	["oklch(0.78 0.13 165)", "oklch(0.47 0.1 170)"], // Hoarder: jade
	["oklch(0.68 0.16 250)", "oklch(0.42 0.15 262)"], // Collector: sapphire
	["oklch(0.7 0.17 305)", "oklch(0.42 0.15 300)"], // Curator: amethyst
	["oklch(0.68 0.2 18)", "oklch(0.44 0.17 22)"], // Archivist: ruby
];

const GEM = "M24 2L42 12.5V35.5L24 50L6 35.5V12.5Z";
const GEM_TABLE = "M24 10.5L35 17V31.5L24 40L13 31.5V17Z";

/** Item collector: a cut gem in the rank's colour, the level on its table. */
function CollectorGem({
	id,
	level,
	complete,
	showNumber,
}: {
	id: string;
	level: number;
	complete: boolean;
	showNumber: boolean;
}) {
	const [light, dark] =
		COLLECTOR_COLORS[collectorRankIndex(level)] ?? COLLECTOR_COLORS[0];
	return (
		<>
			<defs>
				<linearGradient id={`${id}-c`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</linearGradient>
				<linearGradient id={`${id}-t`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="white" stopOpacity={0.35} />
					<stop offset="1" stopColor="white" stopOpacity={0.05} />
				</linearGradient>
			</defs>
			<path d={GEM} fill={`url(#${id}-c)`} />
			{complete ? <SpectrumStrip clip={`${GEM}${GEM_TABLE}`} id={id} /> : null}
			<path
				d="M24 2L24 10.5M42 12.5L35 17M42 35.5L35 31.5M24 50L24 40M6 35.5L13 31.5M6 12.5L13 17"
				stroke="white"
				strokeOpacity={0.35}
				strokeWidth={1}
			/>
			<path
				d={GEM_TABLE}
				fill={`url(#${id}-t)`}
				stroke="white"
				strokeOpacity={0.45}
			/>
			{showNumber ? (
				<LevelNumber level={level} outline={dark} y={30.5} />
			) : null}
		</>
	);
}

const PLAYING_CARD =
	"M15 4H33A4 4 0 0 1 37 8V40A4 4 0 0 1 33 44H15A4 4 0 0 1 11 40V8A4 4 0 0 1 15 4Z";
const PLAYING_CARD_INNER =
	"M16.5 7H31.5A2.5 2.5 0 0 1 34 9.5V38.5A2.5 2.5 0 0 1 31.5 41H16.5A2.5 2.5 0 0 1 14 38.5V9.5A2.5 2.5 0 0 1 16.5 7Z";

/** Card collector: a fanned hand of three cards, the level on the front. */
function CollectorCards({
	id,
	level,
	complete,
	showNumber,
}: {
	id: string;
	level: number;
	complete: boolean;
	showNumber: boolean;
}) {
	const [light, dark] =
		COLLECTOR_COLORS[collectorRankIndex(level)] ?? COLLECTOR_COLORS[0];
	return (
		<>
			<defs>
				<linearGradient id={`${id}-f`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor={light} />
					<stop offset="1" stopColor={dark} />
				</linearGradient>
			</defs>
			<path
				d={PLAYING_CARD}
				fill={dark}
				stroke="white"
				strokeOpacity={0.3}
				transform="rotate(-16 24 46)"
			/>
			<path
				d={PLAYING_CARD}
				fill={dark}
				opacity={0.85}
				stroke="white"
				strokeOpacity={0.3}
				transform="rotate(12 24 46)"
			/>
			<path d={PLAYING_CARD} fill={`url(#${id}-f)`} />
			{complete ? (
				<SpectrumStrip clip={`${PLAYING_CARD}${PLAYING_CARD_INNER}`} id={id} />
			) : (
				<path
					d={PLAYING_CARD_INNER}
					fill="none"
					stroke="white"
					strokeOpacity={0.4}
				/>
			)}
			<path d="M18 9.5L20 12L18 14.5L16 12Z" fill="white" opacity={0.7} />
			{showNumber ? (
				<LevelNumber level={level} outline={dark} y={29.5} />
			) : null}
		</>
	);
}

const collectorRankIndex = (level: number) =>
	Math.min(5, Math.floor(level / 5));

export type LevelKind = "career" | "season" | CollectorKind;

function badgeLabel(kind: LevelKind, n: number, complete: boolean): string {
	if (kind === "career") {
		return careerLabel(n);
	}
	if (kind === "season") {
		return seasonLabel(n);
	}
	return `${collectorLabel(kind, n)}${complete ? ", Completionist" : ""}`;
}

/** One level badge. `size` is its height in px. */
export function LevelBadge({
	kind,
	level,
	size = 40,
	showNumber = size >= 28,
	complete = false,
	className,
}: {
	kind: LevelKind;
	level: number;
	size?: number;
	/** The number inside the badge; off by default below 28 px. */
	showNumber?: boolean;
	/** Collector badges: everything collected (a rim in the 2026 colours). */
	complete?: boolean;
	className?: string;
}) {
	const id = `lb${useId().replace(/[^a-zA-Z0-9]/gu, "")}`;
	const n = Number.isFinite(level) ? Math.max(1, Math.floor(level)) : 1;
	const label = badgeLabel(kind, n, complete);
	let art: ReactNode;
	if (kind === "season") {
		art = <SeasonCard id={id} level={n} showNumber={showNumber} />;
	} else if (kind === "items") {
		art = (
			<CollectorGem
				complete={complete}
				id={id}
				level={n}
				showNumber={showNumber}
			/>
		);
	} else if (kind === "cards") {
		art = (
			<CollectorCards
				complete={complete}
				id={id}
				level={n}
				showNumber={showNumber}
			/>
		);
	} else {
		const rank = careerRank(n);
		art =
			rank.kind === "prestige" ? (
				<PrestigeMedal id={id} level={n} rank={rank} showNumber={showNumber} />
			) : (
				<CareerShield id={id} level={n} rank={rank} showNumber={showNumber} />
			);
	}
	return (
		<svg
			aria-label={label}
			className={cn(
				"level-badge inline-block shrink-0 overflow-visible drop-shadow-[0_1px_1px_rgb(0_0_0/0.25)]",
				className
			)}
			height={size}
			role="img"
			viewBox={VIEW_BOX}
			width={(size * 64) / 62}
			xmlns="http://www.w3.org/2000/svg"
		>
			<title>{label}</title>
			{art}
		</svg>
	);
}

/** A small badge with the number beside it, for chat, lists and rows. */
export function LevelChip({
	kind = "career",
	level,
	complete,
	className,
}: {
	kind?: LevelKind;
	level: number;
	complete?: boolean;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"text-muted-foreground inline-flex items-center gap-1 text-xs leading-none font-semibold tabular-nums",
				className
			)}
		>
			<LevelBadge
				complete={complete}
				kind={kind}
				level={level}
				showNumber={false}
				size={16}
			/>
			<span aria-hidden>{Math.max(1, Math.floor(level) || 1)}</span>
		</span>
	);
}
