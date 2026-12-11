import { LEGENDS } from "./legends-data";
import { LegendGlyphArt, TitanCrest } from "./legends-glyphs";

/** Where each banner stands on the road, from the gate (0) to the viewer (1). */
const ROAD_STOPS = [0.1, 0.2, 0.36, 0.5, 0.66, 0.8, 0.96] as const;

const TEAM = { blu: "#5b87a6", red: "#b8413e" } as const;

/** Stars from a fixed seed, so server and browser draw the same sky. */
function stars(count: number) {
	let seed = 2026;
	const rand = () => {
		seed = (seed * 16_807) % 2_147_483_647;
		return seed / 2_147_483_647;
	};
	return Array.from({ length: count }, () => ({
		o: 0.3 + rand() * 0.7,
		r: 0.6 + rand() * 1.5,
		x: rand() * 1600,
		y: rand() * 470,
	}));
}

const STARS = stars(90);

function RoadBanner({ index }: { index: number }) {
	const legend = LEGENDS[index];
	const t = ROAD_STOPS[index] ?? 0;
	if (!legend) {
		return null;
	}
	const left = index % 2 === 0;
	const s = 0.42 + 0.78 * t;
	const edge = left ? 760 - 330 * t - 34 * s : 840 + 330 * t + 34 * s;
	const y = 640 + 260 * t;
	return (
		<g transform={`translate(${edge} ${y}) scale(${left ? -s : s} ${s})`}>
			<line stroke="#120c1f" strokeWidth="5" x1="0" x2="0" y1="0" y2="-228" />
			<circle cx="0" cy="-232" fill="#e9c47a" r="5" />
			<g className="rotl-sway" style={{ animationDelay: `${index * -0.7}s` }}>
				<path
					d="M3 -220 H55 V-110 L29 -126 L3 -110 Z"
					fill={TEAM[legend.team]}
					stroke="#e9c47a"
					strokeWidth="2.5"
				/>
				<g
					color="#f4e3bd"
					transform={`translate(${left ? 47 : 11} -200) scale(${left ? -0.9 : 0.9} 0.9)`}
				>
					<LegendGlyphArt glyph={legend.glyph} />
				</g>
			</g>
		</g>
	);
}

/**
 * The opening scene: night over the titan fortress, its gate thrown open and
 * light pouring down a road lined with the banners of the old legends. Pure
 * SVG; the sway and the rays move only when motion is allowed.
 */
export function LegendsHeroScene() {
	return (
		<svg
			aria-hidden="true"
			className="rotl-scene"
			focusable="false"
			preserveAspectRatio="xMidYMax slice"
			viewBox="0 0 1600 900"
		>
			<defs>
				<linearGradient id="rotl-sky" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#101519" />
					<stop offset="0.42" stopColor="#1c2730" />
					<stop offset="0.62" stopColor="#3b2b2a" />
					<stop offset="0.74" stopColor="#8e4a2e" />
					<stop offset="0.8" stopColor="#e8964a" />
				</linearGradient>
				<radialGradient
					cx="800"
					cy="585"
					gradientUnits="userSpaceOnUse"
					id="rotl-glow"
					r="430"
				>
					<stop offset="0" stopColor="#fff2c9" />
					<stop offset="0.22" stopColor="#f7c46b" stopOpacity="0.9" />
					<stop offset="0.55" stopColor="#e07a3a" stopOpacity="0.35" />
					<stop offset="1" stopColor="#e07a3a" stopOpacity="0" />
				</radialGradient>
				<linearGradient id="rotl-road" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#f6d38c" />
					<stop offset="0.35" stopColor="#8a5a3a" />
					<stop offset="1" stopColor="#1b1816" />
				</linearGradient>
				<linearGradient id="rotl-stone" x1="0" x2="0" y1="0" y2="1">
					<stop offset="0" stopColor="#3a322c" />
					<stop offset="1" stopColor="#1e1a17" />
				</linearGradient>
				<linearGradient id="rotl-ray" x1="0" x2="0" y1="1" y2="0">
					<stop offset="0" stopColor="#ffe2a0" stopOpacity="0.55" />
					<stop offset="1" stopColor="#ffe2a0" stopOpacity="0" />
				</linearGradient>
			</defs>

			<rect fill="url(#rotl-sky)" height="900" width="1600" />
			<g fill="#f4ead2">
				{STARS.map((s) => (
					<circle
						cx={s.x}
						cy={s.y}
						key={`${s.x}-${s.y}`}
						opacity={s.o}
						r={s.r}
					/>
				))}
			</g>
			<circle cx="1270" cy="160" fill="#f6e9cc" r="44" />
			<circle cx="1290" cy="148" fill="#1c2730" opacity="0.9" r="40" />

			{/* far ridges */}
			<path
				d="M0 600 L110 548 L220 582 L340 512 L450 566 L560 530 L660 574 L760 540 L860 566 L980 520 L1100 572 L1230 508 L1350 560 L1470 530 L1600 566 V900 H0 Z"
				fill="#2c2522"
			/>
			<circle cx="800" cy="585" fill="url(#rotl-glow)" r="430" />
			<g className="rotl-rays">
				<path d="M800 600 L560 120 L640 110 Z" fill="url(#rotl-ray)" />
				<path d="M800 600 L740 60 L820 60 Z" fill="url(#rotl-ray)" />
				<path d="M800 600 L960 100 L1040 120 Z" fill="url(#rotl-ray)" />
				<path d="M800 600 L380 260 L430 220 Z" fill="url(#rotl-ray)" />
				<path d="M800 600 L1180 220 L1230 260 Z" fill="url(#rotl-ray)" />
			</g>
			{/* near hills */}
			<path
				d="M0 690 C180 640 340 660 520 640 C620 630 700 640 760 640 L840 640 C900 640 980 628 1090 640 C1260 660 1420 636 1600 668 V900 H0 Z"
				fill="#1b1816"
			/>

			{/* the fortress: two towers and a wall with the gate open */}
			<g fill="url(#rotl-stone)">
				<path d="M586 640 V318 h14 v-18 h18 v18 h16 v-18 h18 v18 h16 v-18 h18 v18 h10 V640 Z" />
				<path d="M904 640 V318 h10 v-18 h18 v18 h16 v-18 h18 v18 h16 v-18 h18 v18 h14 V640 Z" />
				<path
					clipRule="evenodd"
					d="M706 640 V410 H894 V640 Z M748 640 V528 A52 52 0 0 1 852 528 V640 Z"
					fillRule="evenodd"
				/>
			</g>
			<path
				d="M748 640 V528 A52 52 0 0 1 852 528 V640 Z"
				fill="#ffe7ad"
				opacity="0.92"
			/>
			<g fill="#f7c46b" opacity="0.85">
				<rect height="26" rx="2" width="10" x="626" y="380" />
				<rect height="26" rx="2" width="10" x="964" y="380" />
				<rect height="26" rx="2" width="10" x="626" y="470" />
				<rect height="26" rx="2" width="10" x="964" y="470" />
			</g>
			<g transform="translate(800 352) scale(0.9)">
				<TitanCrest />
			</g>

			{/* the road home */}
			<path d="M760 640 H840 L1170 900 H430 Z" fill="url(#rotl-road)" />

			{/* three travellers on their way back */}
			<g fill="#120f0d">
				<g transform="translate(772 742) scale(0.62)">
					<circle cx="0" cy="-74" r="11" />
					<path d="M-14 -60 h28 l6 40 h-10 l-3 40 h-8 l-1 -36 l-1 36 h-8 l-3 -40 h-10 Z" />
					<rect
						height="10"
						rx="3"
						transform="rotate(-14)"
						width="46"
						x="-6"
						y="-66"
					/>
				</g>
				<g transform="translate(828 760) scale(0.7)">
					<circle cx="0" cy="-80" r="12" />
					<path d="M-22 -64 h44 l8 44 h-12 l-4 40 h-10 l-4 -36 l-4 36 h-10 l-4 -40 h-12 Z" />
				</g>
				<g transform="translate(870 730) scale(0.55)">
					<circle cx="0" cy="-72" r="10" />
					<path d="M-12 -58 h24 l5 38 h-9 l-3 40 h-7 l-2 -36 l-2 36 h-7 l-3 -40 h-9 Z" />
					<path d="M10 -54 l22 -30 4 3 -22 30 z" />
				</g>
			</g>

			{LEGENDS.map((l, i) => (
				<RoadBanner index={i} key={l.id} />
			))}
		</svg>
	);
}
