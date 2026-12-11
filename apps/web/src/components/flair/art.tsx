// The flair art: original drawings in inline SVG and CSS (flair.css). No
// hooks, so the wrappers render on the server as well as in client trees.
// Every piece is decorative (aria-hidden) and marked `data-flair-art`, the
// hook the quiet look and "Show other players' flair" use to hide it.
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { flairSlug, isAnimated } from "./flair-model";

export const ART = { "aria-hidden": true, "data-flair-art": "" } as const;

/*
 * The hats are drawn in hat-art.tsx, a chunk of its own: most players wear no
 * hat, so pages load the drawings only when one is on show (player-avatar.tsx).
 */

/* ------------------------------- backdrops ------------------------------- */

/**
 * An avatar backdrop: fills the avatar's circle behind the picture (drawn in
 * flair.css). It shows where the picture is see-through, which is the
 * in-game look; a Steam picture covers it.
 */
export function BackdropArt({ id }: { id: string }) {
	return (
		<span
			{...ART}
			className={cn(
				"flair-backdrop",
				`flair-backdrop--${flairSlug(id)}`,
				isAnimated(id) && "flair-anim"
			)}
		/>
	);
}

/* -------------------------------- frames --------------------------------- */

/** Laurel leaves: two branches up the sides, open at the top and bottom. */
const LAUREL_ANGLES = [24, 40, 56, 72, 88, 104, 120];

function Laurel() {
	return (
		<g fill="currentColor">
			{LAUREL_ANGLES.flatMap((a) => [
				<ellipse
					cx="66"
					cy="122"
					key={`l${a}`}
					rx="7.5"
					ry="3.2"
					transform={`rotate(${a} 66 66) rotate(-24 66 122)`}
				/>,
				<ellipse
					cx="66"
					cy="122"
					key={`r${a}`}
					rx="7.5"
					ry="3.2"
					transform={`rotate(${-a} 66 66) rotate(24 66 122)`}
				/>,
			])}
			<circle cx="66" cy="123" r="3.2" />
		</g>
	);
}

const FRAME_SHAPES: Record<string, ReactNode> = {
	dashed: (
		<circle
			cx="66"
			cy="66"
			fill="none"
			r="56"
			stroke="currentColor"
			strokeDasharray="9 6"
			strokeLinecap="round"
			strokeWidth="4.5"
		/>
	),
	double: (
		<g fill="none" stroke="currentColor" strokeWidth="2.6">
			<circle cx="66" cy="66" r="53.5" />
			<circle cx="66" cy="66" r="60" />
		</g>
	),
	ember: (
		<g fill="none" stroke="currentColor">
			<circle
				className="flair-ember-glow"
				cx="66"
				cy="66"
				r="56"
				strokeWidth="10"
			/>
			<circle cx="66" cy="66" r="55" strokeWidth="3.5" />
		</g>
	),
	laurel: <Laurel />,
	ring: (
		<circle
			cx="66"
			cy="66"
			fill="none"
			r="55"
			stroke="currentColor"
			strokeWidth="4"
		/>
	),
};

/** An avatar frame, drawn around the avatar. */
export function FrameArt({ id }: { id: string }) {
	const slug = flairSlug(id);
	const className = cn(
		"flair-frame",
		`flair-frame--${slug}`,
		isAnimated(id) && "flair-anim"
	);
	if (slug === "spectrum") {
		// A conic gradient cut to a ring by a mask (flair.css).
		return <span {...ART} className={className} />;
	}
	const shape = FRAME_SHAPES[slug];
	if (!shape) {
		return null;
	}
	return (
		<svg
			{...ART}
			aria-hidden="true"
			className={className}
			focusable="false"
			viewBox="0 0 132 132"
		>
			{shape}
		</svg>
	);
}

/* -------------------------------- effects -------------------------------- */

interface Particle {
	c?: string;
	d: number;
	s: number;
	x: number;
	y: number;
}

/** Fixed spots (no randomness, so the server and the client draw the same). */
const SPOTS: Particle[] = [
	{ d: 0.2, s: 1, x: 6, y: 18 },
	{ d: 1.4, s: 0.7, x: 13, y: 62 },
	{ d: 2.1, s: 1.2, x: 21, y: 34 },
	{ d: 0.8, s: 0.8, x: 29, y: 74 },
	{ d: 2.6, s: 1, x: 36, y: 12 },
	{ d: 1.1, s: 0.6, x: 44, y: 48 },
	{ d: 0.5, s: 1.1, x: 52, y: 22 },
	{ d: 1.9, s: 0.9, x: 59, y: 66 },
	{ d: 2.9, s: 0.7, x: 66, y: 38 },
	{ d: 0.3, s: 1.2, x: 73, y: 80 },
	{ d: 1.6, s: 0.8, x: 80, y: 16 },
	{ d: 2.3, s: 1, x: 87, y: 54 },
	{ d: 0.9, s: 0.6, x: 93, y: 30 },
	{ d: 2.5, s: 0.9, x: 97, y: 70 },
];

const AURORA: Particle[] = [
	{ c: "oklch(0.896 0.184 152.9 / 0.9)", d: 0, s: 1, x: 0, y: 4 },
	{ c: "oklch(0.878 0.138 202.9 / 0.85)", d: 4, s: 1, x: 0, y: 22 },
	{ c: "oklch(0.674 0.289 320.6 / 0.7)", d: 8, s: 1, x: 0, y: 40 },
];

/** The 2026 colours, for confetti. */
const PALETTE = [
	"oklch(0.831 0.139 72)",
	"oklch(0.699 0.226 351.9)",
	"oklch(0.674 0.289 320.6)",
	"oklch(0.649 0.189 276)",
	"oklch(0.878 0.138 202.9)",
	"oklch(0.896 0.184 152.9)",
	"oklch(0.938 0.2 122.8)",
];

/** SPOTS again, shifted, for effects that need twice as many particles. */
const SPOTS_2: Particle[] = SPOTS.map((p) => ({
	...p,
	d: p.d + 3.1,
	x: (p.x + 4) % 100,
	y: (p.y + 41) % 100,
}));

const SHOOTING: Particle[] = [
	{ d: 0, s: 1, x: 8, y: 10 },
	{ d: 2.3, s: 0.8, x: 46, y: 4 },
	{ d: 4.1, s: 1.1, x: 22, y: 38 },
	{ d: 5.8, s: 0.7, x: 64, y: 22 },
];

/** A storm: a flash, a bolt and a cloud bank, then the rain. */
const STORM: Particle[] = [
	{ d: 0, s: 1, x: 0, y: 0 },
	{ d: 0, s: 1, x: 68, y: 0 },
	{ d: 0, s: 1, x: 0, y: 0 },
	...SPOTS,
	...SPOTS_2,
];

/**
 * Each effect: its class (flair.css, flair-effects.css), its particles, and
 * whether `--y` is a height in % (particles that stay put) or a px offset
 * along the path (particles that travel: translateY takes no % of the parent).
 */
const EFFECTS: Record<
	string,
	{ className: string; particles: Particle[]; unit: "%" | "px" }
> = {
	aurora: { className: "flair-fx-aurora", particles: AURORA, unit: "%" },
	bubbles: { className: "flair-fx-bubbles", particles: SPOTS, unit: "px" },
	confetti: {
		className: "flair-fx-confetti",
		particles: [...SPOTS, ...SPOTS_2].map((p, i) => ({
			...p,
			c: PALETTE[i % PALETTE.length],
		})),
		unit: "px",
	},
	embers: { className: "flair-fx-embers", particles: SPOTS, unit: "px" },
	fireflies: { className: "flair-fx-fireflies", particles: SPOTS, unit: "%" },
	hearts: { className: "flair-fx-hearts", particles: SPOTS, unit: "px" },
	"shooting-stars": {
		className: "flair-fx-shooting",
		particles: SHOOTING,
		unit: "%",
	},
	snow: {
		className: "flair-fx-snow",
		particles: [...SPOTS, ...SPOTS_2],
		unit: "px",
	},
	sparkle: { className: "flair-fx-sparkle", particles: SPOTS, unit: "%" },
	storm: { className: "flair-fx-storm", particles: STORM, unit: "px" },
};

/** Effect slugs that have a drawing (tests). */
export const EFFECT_SLUGS = Object.keys(EFFECTS);

const particleStyle = (p: Particle, unit: "%" | "px"): CSSProperties =>
	({
		"--c": p.c,
		"--d": `${p.d}s`,
		"--s": p.s,
		"--x": `${p.x}%`,
		"--y": `${unit === "%" ? p.y : Math.round(p.y * 2.2)}${unit}`,
	}) as CSSProperties;

/**
 * The particles of a profile effect (the moving parts are `<i>`, flair.css).
 * `onScreen` is set by ProfileEffect while the header is visible.
 */
export function EffectArt({
	id,
	onScreen = true,
	className,
}: {
	id: string;
	onScreen?: boolean;
	className?: string;
}) {
	const effect = EFFECTS[flairSlug(id)];
	if (!effect) {
		return null;
	}
	const { unit } = effect;
	return (
		<span
			{...ART}
			className={cn("flair-effect", effect.className, className)}
			data-on-screen={onScreen ? "" : undefined}
		>
			{effect.particles.map((p, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a fixed decorative list
				<i key={i} style={particleStyle(p, unit)} />
			))}
		</span>
	);
}

/** A profile banner preset, drawn as a layer over the header's own background. */
export function BannerArt({
	id,
	className,
}: {
	id: string;
	className?: string;
}) {
	return (
		<span
			{...ART}
			className={cn(
				"flair-banner",
				`flair-banner--${flairSlug(id)}`,
				isAnimated(id) && "flair-anim",
				className
			)}
		/>
	);
}
