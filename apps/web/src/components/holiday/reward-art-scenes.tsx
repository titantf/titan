"use client";

// Christmas Season reward art for what surrounds a player: the snowfall
// effect, the gingerbread banner, the frost name style, the holiday crate and
// the season badge. Styles: .xmas-reward* in xmas-season.css.
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { onCircle, seeded, useUid } from "./reward-art-kit";
import { XmasCrate } from "./xmas-crate";
import "@/seasons.css";
import "@/xmas-season.css";

/** Snowfall profile effect: a profile card under a gentle snowfall. */
export function SnowfallEffectArt({ className }: { className?: string }) {
	const rnd = seeded(77);
	const flakes = Array.from({ length: 22 }, () => ({
		d: (4 + rnd() * 4).toFixed(2),
		delay: (-rnd() * 8).toFixed(2),
		r: (0.8 + rnd() * 1.8).toFixed(2),
		x: (10 + rnd() * 100).toFixed(1),
		/** Where it rests when nothing moves (reduced motion, Quiet look). */
		y: (8 + rnd() * 104).toFixed(0),
	}));
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<rect fill="#13223a" height="76" rx="10" width="92" x="14" y="24" />
			<rect fill="#1b3150" height="22" rx="10" width="92" x="14" y="24" />
			<circle
				cx="34"
				cy="48"
				fill="#5d7391"
				r="10"
				stroke="#13223a"
				strokeWidth="3"
			/>
			<rect fill="#5d7391" height="5" rx="2.5" width="40" x="26" y="66" />
			<rect fill="#33476a" height="4" rx="2" width="58" x="26" y="76" />
			<rect fill="#33476a" height="4" rx="2" width="46" x="26" y="85" />
			<path
				d="M14 92c14-6 26-2 38-3s24-6 34-2 16 2 20 0v3a10 10 0 0 1-10 10H24a10 10 0 0 1-10-10Z"
				fill="#f7fbff"
			/>
			<g className="xmas-reward-flakes" fill="#f7fbff">
				{flakes.map((f) => (
					<circle
						cx={f.x}
						cy="0"
						key={`${f.x}-${f.r}`}
						r={f.r}
						style={
							{
								"--fall-d": `${f.d}s`,
								"--fall-delay": `${f.delay}s`,
								"--y": `${f.y}px`,
							} as CSSProperties
						}
					/>
				))}
			</g>
		</svg>
	);
}

/** Gingerbread banner: a biscuit strip piped with icing, and a fellow with a bite out of him. */
export function GingerbreadBannerArt({ className }: { className?: string }) {
	const u = useUid();
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<linearGradient id={`ginger-${u}`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#c27a3e" />
					<stop offset="1" stopColor="#8f5427" />
				</linearGradient>
			</defs>
			<rect
				fill={`url(#ginger-${u})`}
				height="60"
				rx="8"
				width="112"
				x="4"
				y="30"
			/>
			{/* Icing piped along the edges */}
			<path
				d="M10 38q4 5 8 0t8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0M10 82q4-5 8 0t8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0 8 0"
				fill="none"
				stroke="#fdf6ec"
				strokeLinecap="round"
				strokeWidth="2.2"
			/>
			{/* Gumdrops */}
			<g>
				<path d="M18 66a5 5 0 0 1 10 0Z" fill="#c81d45" />
				<path d="M30 66a5 5 0 0 1 10 0Z" fill="#2f8a5a" />
				<path d="M98 66a5 5 0 0 1 10 0Z" fill="#e6b04a" />
				<circle cx="21" cy="63" fill="#fff" opacity="0.5" r="1" />
				<circle cx="33" cy="63" fill="#fff" opacity="0.5" r="1" />
				<circle cx="101" cy="63" fill="#fff" opacity="0.5" r="1" />
			</g>
			{/* The gingerbread fellow, a bite taken out of his head */}
			<g transform="translate(70 60)">
				<path
					d="M0-24a8 8 0 0 1 8 8 8 8 0 0 1-3 6l13 4a4 4 0 0 1-2 7l-9-2 3 14 6 9a4 4 0 0 1-7 4l-9-12-9 12a4 4 0 0 1-7-4l6-9 3-14-9 2a4 4 0 0 1-2-7l13-4a8 8 0 0 1-3-6 8 8 0 0 1 8-8Z"
					fill="#a8632d"
					stroke="#6b3a14"
					strokeWidth="1"
				/>
				{/* The bite */}
				<circle cx="7.5" cy="-21" fill="#bd763c" r="4.2" />
				<circle cx="10" cy="-18.5" fill="#bd763c" r="2.6" />
				<g fill="none" stroke="#fdf6ec" strokeLinecap="round" strokeWidth="1.4">
					<path d="M-3-13q3 2 6 0" />
					<path d="M-14-5q2 1.5 0 3M14-5q-2 1.5 0 3" />
					<path d="M-6 19q1.5 2 0 4M6 19q-1.5 2 0 4" />
				</g>
				<circle cx="-3" cy="-18" fill="#fdf6ec" r="1.2" />
				<circle cx="3" cy="-18" fill="#fdf6ec" r="1.2" />
				<circle cx="0" cy="-2" fill="#c81d45" r="1.6" />
				<circle cx="0" cy="4" fill="#2f8a5a" r="1.6" />
			</g>
		</svg>
	);
}

/** Frost name style: lettering of ice, icicles hanging off it. */
export function FrostNameArt({ className }: { className?: string }) {
	const u = useUid();
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<linearGradient id={`ice-${u}`} x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#ffffff" />
					<stop offset="0.5" stopColor="#cfe6f5" />
					<stop offset="1" stopColor="#7fb6dc" />
				</linearGradient>
			</defs>
			<text
				className="xmas-reward-frost-name"
				fill={`url(#ice-${u})`}
				fontSize="27"
				stroke="#1d4f78"
				strokeWidth="0.8"
				textAnchor="middle"
				x="60"
				y="66"
			>
				Frosty
			</text>
			<path
				d="M22 70l2 8 2-8M38 70l1.5 12 1.5-12M58 70l1.6 7 1.6-7M76 70l2 11 2-11M93 70l1.4 6 1.4-6"
				fill="#dcecf8"
				opacity="0.95"
				stroke="#dcecf8"
				strokeLinejoin="round"
				strokeWidth="1.1"
			/>
			<path
				d="M20 43c8-3 14-2 22-1M80 41c7-2 13-1 20 1"
				fill="none"
				opacity="0.7"
				stroke="#f7fbff"
				strokeLinecap="round"
				strokeWidth="2"
			/>
		</svg>
	);
}

/** The Holiday crate. */
export function HolidayCrateArt({ className }: { className?: string }) {
	return (
		<span className={cn("xmas-reward-crate", className)}>
			<XmasCrate />
		</span>
	);
}

/**
 * The Christmas Season badge (battle pass tier 50, and the community goal at
 * 100%): a gold medal stamped with a snowflake in a pine wreath, a cranberry
 * ribbon across the bottom.
 */
export function ChristmasSeasonBadgeArt({ className }: { className?: string }) {
	const u = useUid();
	const rnd = seeded(1225);
	let needles = "";
	for (let i = 0; i < 120; i += 1) {
		const a = (i / 120) * Math.PI * 2;
		const r = 40 + (rnd() - 0.5) * 4;
		const x = 60 + Math.cos(a) * r;
		const y = 56 + Math.sin(a) * r;
		const t = a + (rnd() - 0.5) * 2.4;
		const len = 6 + rnd() * 5;
		needles += `M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.cos(t) * len).toFixed(1)} ${(Math.sin(t) * len).toFixed(1)}`;
	}
	const berries = [0.3, 1.25, 2.2, 3.4, 4.3, 5.4].map((a) =>
		onCircle(60, 56, 42, a)
	);
	return (
		<svg aria-hidden="true" className={className} viewBox="0 0 120 120">
			<defs>
				<linearGradient id={`medal-${u}`} x1="0" x2="1" y1="0" y2="1">
					<stop offset="0" stopColor="#fff3b8" />
					<stop offset="0.48" stopColor="#f3c14b" />
					<stop offset="1" stopColor="#c0861a" />
				</linearGradient>
			</defs>
			<path
				d={needles}
				fill="none"
				stroke="#15583c"
				strokeLinecap="round"
				strokeWidth="2.6"
			/>
			<path
				d={needles}
				fill="none"
				opacity="0.55"
				stroke="#2a8a5a"
				strokeLinecap="round"
				strokeWidth="1.2"
				transform="translate(-0.8 -0.8)"
			/>
			{berries.map((b) => (
				<g key={`${b.x.toFixed(1)}`}>
					<circle cx={b.x - 2} cy={b.y} fill="#b5153c" r="3" />
					<circle cx={b.x + 2} cy={b.y + 1} fill="#c81d45" r="3" />
					<circle
						cx={b.x - 2.8}
						cy={b.y - 0.8}
						fill="#fff"
						opacity="0.55"
						r="0.9"
					/>
				</g>
			))}
			<circle cx="60" cy="56" fill="#7a520a" r="27" />
			<circle cx="60" cy="56" fill={`url(#medal-${u})`} r="24" />
			<circle
				cx="60"
				cy="56"
				fill="none"
				r="20"
				stroke="#7a520a"
				strokeDasharray="1.2 2.4"
				strokeOpacity="0.55"
				strokeWidth="1.4"
			/>
			<g stroke="#7a520a" strokeLinecap="round" strokeWidth="2.6">
				<path d="M60 42v28M47.9 49l24.2 14M47.9 63l24.2-14" />
				<path
					d="M60 46l-3.5-3M60 46l3.5-3M60 66l-3.5 3M60 66l3.5 3"
					strokeWidth="1.8"
				/>
			</g>
			<g opacity="0.6" stroke="#fff8dc" strokeLinecap="round" strokeWidth="0.9">
				<path d="M60.7 42.5v28M48.6 49.5l24.2 14M48.6 63.5l24.2-14" />
			</g>
			{/* Snow on the wreath's crown */}
			<path
				d="M38 24c6-5 14-8 22-8s16 3 22 8"
				fill="none"
				stroke="#f7fbff"
				strokeLinecap="round"
				strokeWidth="3.4"
			/>
			{/* The ribbon */}
			<path d="M14 92 22 84 22 104 14 98 6 100Z" fill="#760a25" />
			<path d="M106 92 98 84 98 104 106 98 114 100Z" fill="#760a25" />
			<path d="M20 82H100V102H20Z" fill="#b5153c" />
			<path d="M20 84.5H100M20 99.5H100" stroke="#e9c46a" strokeWidth="1" />
			<text
				className="xmas-reward-ribbon-text"
				fill="#fdf6ec"
				fontSize="7.4"
				letterSpacing="0.6"
				textAnchor="middle"
				x="60"
				y="95.2"
			>
				CHRISTMAS 2026
			</text>
		</svg>
	);
}
