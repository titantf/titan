"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	type ComponentProps,
	type ReactNode,
	useEffect,
	useId,
	useState,
} from "react";

import {
	TF2_TONES,
	Tf2BulbPart,
	Tf2LightDefs,
	type Tf2Tone,
	tf2Tone,
} from "@/components/holiday/tf2-lights";
import { useSnowSetting } from "@/hooks/use-seasonal-theme";
import "@/seasons.css";
import "@/xmas-season.css";

/*
 * The Christmas Season's dressing: a pine garland with bows and bulbs, a
 * fall of snow, a drift along the floor, holly and a wax seal. Our own
 * drawings. The idea of seasonal touches (snow, a hat, card accents) comes
 * from Jia Wei's portfolio (portfolio-dex: components/seasonal-effects.tsx,
 * SeasonalCardAccent.tsx); none of its code is used here. Styles:
 * xmas-season.css. Every piece is decorative (aria-hidden, no pointer events).
 */

/** A small seeded random, so the garland is the same on server and client. */
function seeded(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16_807) % 2_147_483_647;
		return (s - 1) / 2_147_483_646;
	};
}

const W = 1200;
const SWAG = 300;
const ANCHORS = [0, 300, 600, 900, 1200];
const TOP = 12;
const SAG = 74;

/** A point on the swag between two anchors (a quadratic sag). */
function swagPoint(a: number, b: number, t: number): [number, number] {
	const cx = (a + b) / 2;
	const x = (1 - t) ** 2 * a + 2 * (1 - t) * t * cx + t ** 2 * b;
	const y = (1 - t) ** 2 * TOP + 2 * (1 - t) * t * SAG + t ** 2 * TOP;
	return [x, y];
}

const NEEDLE_SHADES = ["#0c3a27", "#145a3b", "#1d7049", "#2a8a5a"] as const;

/**
 * The needles of one swag, one path per shade, and the snow lying on top: the
 * four swags show the same drawing, every second one mirrored, so the page
 * carries it once and not four times (#1459). The bulbs of all four.
 */
const GARLAND = (() => {
	const rnd = seeded(20_261_201);
	const needles: string[][] = NEEDLE_SHADES.map(() => []);
	let snow = "";
	const bulbs: { x: number; y: number; drop: number }[] = [];
	const steps = 64;
	for (let i = 0; i <= steps; i += 1) {
		const [x, y] = swagPoint(0, SWAG, i / steps);
		for (let k = 0; k < 5; k += 1) {
			const shade = Math.floor(rnd() * NEEDLE_SHADES.length);
			const angle = rnd() * Math.PI * 2;
			const len = 7 + rnd() * 8;
			const ox = (rnd() - 0.5) * 6;
			const oy = (rnd() - 0.5) * 6;
			needles[shade]?.push(
				`M${(x + ox).toFixed(1)} ${(y + oy).toFixed(1)}l${(Math.cos(angle) * len).toFixed(1)} ${(Math.sin(angle) * len * 0.8).toFixed(1)}`
			);
		}
		if (i % 2 === 0 && rnd() > 0.25) {
			const w = 4 + rnd() * 9;
			snow += `M${(x - w / 2).toFixed(1)} ${(y - 6 - rnd() * 2).toFixed(1)}h${w.toFixed(1)}`;
		}
	}
	for (const a of ANCHORS.slice(0, -1)) {
		for (const t of [0.22, 0.5, 0.78]) {
			const [x, y] = swagPoint(a, a + SWAG, t);
			bulbs.push({
				drop: 7 + rnd() * 6,
				x,
				y: y + 4,
			});
		}
	}
	return { bulbs, needles: needles.map((n) => n.join("")), snow };
})();

/** Bulb glass width (holiday/tf2-lights.tsx). */
const BULB = 5;

/** One picture of the garland. All of them have the same place and size. */
function GarlandLayer({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<svg
			aria-hidden
			className={className}
			focusable="false"
			preserveAspectRatio="xMidYMin slice"
			viewBox={`0 0 ${W} 120`}
		>
			{children}
		</svg>
	);
}

/** One part of every bulb, or of the bulbs of one colour. */
const bulbParts = (
	id: string,
	part: ComponentProps<typeof Tf2BulbPart>["part"],
	only?: Tf2Tone
) =>
	GARLAND.bulbs.map((b, i) =>
		only && tf2Tone(i) !== only ? null : (
			<Tf2BulbPart
				id={id}
				key={b.x.toFixed(0)}
				part={part}
				size={BULB}
				tone={tf2Tone(i)}
				x={b.x}
				y={b.y + b.drop - 0.75}
			/>
		)
	);

/**
 * A pine garland across the top of a dark stage: four swags, a satin bow at
 * each join, TF2 Festivizer lights, snow on the boughs.
 * `slice` keeps the boughs at their size and crops the sides on a phone.
 *
 * The lights lie in pictures of their own, one for each colour, between the
 * boughs and the bows. In one picture with them, each step of a light drew
 * every needle again, on every frame the page was open.
 */
export function XmasGarland({ className }: { className?: string }) {
	const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	return (
		<span aria-hidden="true" className={cn("xmas-garland", className)}>
			<GarlandLayer>
				<Tf2LightDefs id={uid} />
				{/* The wire the bulbs hang from, under the boughs. */}
				<g fill="none" stroke="var(--tf2-wire)" strokeWidth="1.4">
					{ANCHORS.slice(0, -1).map((a, i) => {
						const b = ANCHORS[i + 1] ?? W;
						return (
							<path
								d={`M${a} ${TOP + 3}Q${(a + b) / 2} ${SAG + 10} ${b} ${TOP + 3}`}
								key={a}
							/>
						);
					})}
				</g>
				<defs>
					<g fill="none" id={`${uid}-swag`} strokeLinecap="round">
						<g strokeWidth="2.4">
							{GARLAND.needles.map((d, i) => (
								<path d={d} key={NEEDLE_SHADES[i]} stroke={NEEDLE_SHADES[i]} />
							))}
						</g>
						<path
							className="xmas-garland-snow"
							d={GARLAND.snow}
							stroke="#f7fbff"
							strokeWidth="4.5"
						/>
					</g>
				</defs>
				{ANCHORS.slice(0, -1).map((a, i) => (
					<use
						href={`#${uid}-swag`}
						key={a}
						transform={
							i % 2 === 0
								? `translate(${a} 0)`
								: `translate(${a + SWAG} 0) scale(-1 1)`
						}
					/>
				))}
				{/* Festivizer bulbs on short drops, their tips where they were */}
				{GARLAND.bulbs.map((b) => (
					<path
						d={`M${b.x} ${b.y}v${b.drop - 1.2}`}
						key={b.x.toFixed(0)}
						stroke="var(--tf2-wire)"
						strokeWidth="1.2"
					/>
				))}
				{bulbParts(uid, "off")}
			</GarlandLayer>
			<span className="tf2-halo">
				{TF2_TONES.map((tone) => (
					<GarlandLayer className={`tf2-lit tf2-lit--${tone}`} key={tone}>
						{bulbParts(uid, "halo", tone)}
					</GarlandLayer>
				))}
			</span>
			{TF2_TONES.map((tone) => (
				<GarlandLayer className={`tf2-lit tf2-lit--${tone}`} key={tone}>
					{bulbParts(uid, "on", tone)}
				</GarlandLayer>
			))}
			<GarlandLayer>
				{bulbParts(uid, "trim")}
				{ANCHORS.map((x) => (
					<Bow key={x} x={x} y={TOP + 2} />
				))}
			</GarlandLayer>
		</span>
	);
}

/** A cranberry satin bow with two tails, centred on (x, y). */
function Bow({ x, y }: { x: number; y: number }) {
	return (
		<g transform={`translate(${x} ${y})`}>
			{/* Tails */}
			<path d="M-3 4 -13 38 -7 34 -3 40 1 6Z" fill="#760a25" />
			<path d="M3 4 14 36 8 33 5 39 -1 6Z" fill="#9c1032" />
			{/* Loops */}
			<path d="M-2 0C-12-14-28-12-26 0-24 10-10 8-2 2Z" fill="#b5153c" />
			<path d="M2 0C12-14 28-12 26 0 24 10 10 8 2 2Z" fill="#a3122f" />
			<path
				d="M-5-1C-12-8-20-8-21-2"
				fill="none"
				opacity="0.5"
				stroke="#ff8ea6"
				strokeLinecap="round"
				strokeWidth="1.6"
			/>
			{/* Knot */}
			<rect fill="#c81d45" height="11" rx="3" width="9" x="-4.5" y="-4.5" />
			<rect
				fill="#ffffff"
				height="2"
				opacity="0.35"
				rx="1"
				width="5"
				x="-2.5"
				y="-3"
			/>
		</g>
	);
}

/**
 * Falling snow for a stage: two tiled layers of flakes drifting down, the
 * near one bigger and quicker. CSS only, stops for reduced motion and the
 * Quiet look, off with the Snow switch (Settings, Customization).
 */
export function XmasSnow({ className }: { className?: string }) {
	const [on] = useSnowSetting();
	if (!on) {
		return null;
	}
	return <span aria-hidden="true" className={cn("xmas-snow", className)} />;
}

/** A soft drift of snow along the bottom of a stage. */
export function XmasDrift({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-drift", className)}
			focusable="false"
			preserveAspectRatio="none"
			viewBox="0 0 400 40"
		>
			<path
				d="M0 40V26C30 18 52 22 80 24S130 12 170 16 230 28 270 22 330 8 365 14 392 22 400 20V40Z"
				fill="#dcecf8"
			/>
			<path
				d="M0 40V32C40 24 70 30 110 30S170 22 210 26 280 34 320 28 380 22 400 26V40Z"
				fill="#f7fbff"
			/>
		</svg>
	);
}

/** Two holly leaves and three berries. */
export function HollySprig({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-holly-sprig", className)}
			focusable="false"
			viewBox="0 0 40 30"
		>
			<path
				d="M20 16C16 10 12 13 9 9 8 12 5 12 3 11 5 14 3 16 1 17 5 19 8 18 9 21 12 18 16 20 20 16Z"
				fill="#1d7049"
				stroke="#0b2f21"
				strokeLinejoin="round"
				strokeWidth="1"
			/>
			<path
				d="M20 16C24 10 28 13 31 9 32 12 35 12 37 11 35 14 37 16 39 17 35 19 32 18 31 21 28 18 24 20 20 16Z"
				fill="#15583c"
				stroke="#0b2f21"
				strokeLinejoin="round"
				strokeWidth="1"
			/>
			<path
				d="M19 16 6 14M21 16 34 14"
				fill="none"
				opacity="0.5"
				stroke="#9fe0bb"
				strokeWidth="0.8"
			/>
			<circle cx="17" cy="19" fill="#b5153c" r="3.6" />
			<circle cx="23" cy="19.5" fill="#c81d45" r="3.6" />
			<circle cx="20" cy="14" fill="#a3122f" r="3.6" />
			<circle cx="16" cy="18" fill="#fff" opacity="0.6" r="1" />
			<circle cx="22" cy="18.5" fill="#fff" opacity="0.6" r="1" />
			<circle cx="19" cy="13" fill="#fff" opacity="0.6" r="1" />
		</svg>
	);
}

/**
 * A cranberry wax seal pressed with a snowflake: the Christmas Season's mark.
 */
export function WaxSeal({ className }: { className?: string }) {
	const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
	const wax = `xmas-wax-${uid}`;
	return (
		<svg
			aria-hidden="true"
			className={cn("xmas-seal", className)}
			focusable="false"
			viewBox="0 0 40 40"
		>
			<defs>
				<radialGradient cx="0.38" cy="0.32" id={wax} r="0.75">
					<stop offset="0" stopColor="#e0405f" />
					<stop offset="0.55" stopColor="#a3122f" />
					<stop offset="1" stopColor="#5e0820" />
				</radialGradient>
			</defs>
			{/* The spill of wax: a wobbly disc. */}
			<path
				d="M20 1.5C24 1 27 3.5 30.5 4.5S37.5 8 38 12.5 37 19 38.5 23 36 31 32 33.5 26 38.5 21 38.5 13 37.5 9.5 35 2.5 30 2 25.5 3.5 18 2.5 13.5 6 6 10 4 16 2 20 1.5Z"
				fill={`url(#${wax})`}
			/>
			<circle
				cx="20"
				cy="20"
				fill="none"
				opacity="0.55"
				r="12.5"
				stroke="#4a0518"
				strokeWidth="1.6"
			/>
			<circle
				cx="20.6"
				cy="20.6"
				fill="none"
				opacity="0.35"
				r="12.5"
				stroke="#ff9fb2"
				strokeWidth="0.8"
			/>
			{/* The snowflake, pressed in: a dark stroke and a light edge. */}
			<g strokeLinecap="round">
				<path
					d="M20 11v18M12.2 15.5l15.6 9M12.2 24.5l15.6-9M20 14l-2.4-2M20 14l2.4-2M20 26l-2.4 2M20 26l2.4 2"
					stroke="#4a0518"
					strokeWidth="1.9"
				/>
				<path
					d="M20.5 11.5v18M12.7 16l15.6 9M12.7 25l15.6-9"
					opacity="0.4"
					stroke="#ffb3c2"
					strokeWidth="0.7"
				/>
			</g>
		</svg>
	);
}

/**
 * Whether the site wears its holiday theme right now: `data-season="christmas"`
 * (the live switch) or `data-holiday="xmas"` (previews, `?holiday=1`) on
 * <html>, as in holiday.css and lib/holiday.ts. Follows the attributes as
 * they change.
 */
export function useHolidayThemeOn(): boolean {
	const [on, setOn] = useState(false);
	useEffect(() => {
		const html = document.documentElement;
		const read = () =>
			setOn(
				html.dataset.season === "christmas" || html.dataset.holiday === "xmas"
			);
		read();
		const observer = new MutationObserver(read);
		observer.observe(html, {
			attributeFilter: ["data-holiday", "data-season"],
			attributes: true,
		});
		return () => observer.disconnect();
	}, []);
	return on;
}
