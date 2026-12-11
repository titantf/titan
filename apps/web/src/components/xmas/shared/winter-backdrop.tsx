// Winter backdrop pieces for the drawn Christmas scenes: a night sky with
// stars and a crescent moon, far hills, pines and a snowy ground. Each piece
// renders SVG children for a parent <svg> (no hooks: server and client
// components can both use them). Shapes come from a seeded random source, so
// the server HTML and the browser agree.
import { round1, seededRandom, XMAS } from "./season";

/** A soft rolling edge from x = 0 to `width` around `baseY`, closed down to `bottom`. */
export function rollingPath(input: {
	amplitude: number;
	baseY: number;
	bottom: number;
	random: () => number;
	step: number;
	width: number;
}): string {
	const { amplitude, baseY, bottom, random, step, width } = input;
	const tops: { x: number; y: number }[] = [];
	for (let x = -step; x <= width + step * 2; x += step) {
		tops.push({ x, y: round1(baseY - random() * amplitude) });
	}
	const first = tops[0] ?? { x: 0, y: baseY };
	let d = `M ${first.x} ${bottom} L ${first.x} ${first.y}`;
	for (let i = 1; i < tops.length - 1; i += 1) {
		const a = tops[i] as { x: number; y: number };
		const b = tops[i + 1] as { x: number; y: number };
		d += ` Q ${a.x} ${a.y} ${round1((a.x + b.x) / 2)} ${round1((a.y + b.y) / 2)}`;
	}
	return `${d} L ${width + step * 2} ${bottom} Z`;
}

/** The night: sky fill, stars above `horizon`, an optional crescent moon. */
export function NightSky({
	width,
	height,
	horizon,
	seed = 2026,
	moon = { r: 34, x: 0.86, y: 0.16 },
	stars = 70,
}: {
	width: number;
	height: number;
	/** Stars stay above this y. */
	horizon: number;
	seed?: number;
	/** Centre as fractions of the width and height, or null for no moon. */
	moon?: { r: number; x: number; y: number } | null;
	stars?: number;
}) {
	const random = seededRandom(seed);
	const dots = Array.from({ length: stars }, (_, i) => ({
		id: i,
		opacity: round1(0.4 + random() * 0.5),
		r: round1(0.6 + random() * 1.1),
		x: round1(random() * width),
		y: round1(random() * horizon * 0.92),
	}));
	const mx = moon ? round1(width * moon.x) : 0;
	const my = moon ? round1(height * moon.y) : 0;
	return (
		<>
			<rect fill={XMAS.sky} height={height} width={width} x="0" y="0" />
			{dots.map((s) => (
				<circle
					cx={s.x}
					cy={s.y}
					fill={XMAS.star}
					key={s.id}
					opacity={s.opacity}
					r={s.r}
				/>
			))}
			{moon ? (
				<>
					<circle cx={mx} cy={my} fill={XMAS.moon} r={moon.r} />
					<circle
						cx={round1(mx - moon.r * 0.42)}
						cy={round1(my - moon.r * 0.14)}
						fill={XMAS.sky}
						r={round1(moon.r * 0.9)}
					/>
				</>
			) : null}
		</>
	);
}

/** Two ranges of far hills along `baseY`, the nearer one a step lighter. */
export function FarHills({
	width,
	baseY,
	bottom,
	seed = 7,
}: {
	width: number;
	baseY: number;
	bottom: number;
	seed?: number;
}) {
	const random = seededRandom(seed);
	return (
		<>
			<path
				d={rollingPath({
					amplitude: 70,
					baseY: baseY - 30,
					bottom,
					random,
					step: 190,
					width,
				})}
				fill={XMAS.hillFar}
			/>
			<path
				d={rollingPath({
					amplitude: 46,
					baseY,
					bottom,
					random,
					step: 150,
					width,
				})}
				fill={XMAS.hill}
			/>
		</>
	);
}

/** A pine: three tiers on a short trunk, standing on (x, y). */
export function Pine({
	x,
	y,
	height,
	fill = XMAS.hillFar,
	snow = false,
}: {
	x: number;
	y: number;
	height: number;
	fill?: string;
	snow?: boolean;
}) {
	const w = height * 0.5;
	const tier = (top: number, bottom: number, half: number) =>
		`M ${round1(x)} ${round1(y - height * top)} L ${round1(x + half)} ${round1(
			y - height * bottom
		)} L ${round1(x - half)} ${round1(y - height * bottom)} Z`;
	return (
		<g>
			<rect
				fill={fill}
				height={round1(height * 0.14)}
				width={round1(w * 0.14)}
				x={round1(x - w * 0.07)}
				y={round1(y - height * 0.14)}
			/>
			<path
				d={`${tier(1, 0.58, w * 0.3)} ${tier(0.74, 0.32, w * 0.42)} ${tier(0.48, 0.08, w * 0.52)}`}
				fill={fill}
			/>
			{snow ? (
				<path
					d={`${tier(1, 0.86, w * 0.1)} ${tier(0.74, 0.62, w * 0.12)}`}
					fill={XMAS.snowShade}
				/>
			) : null}
		</g>
	);
}

/** Snow on the ground from `y` down to `height`, with a shaded drift in front. */
export function SnowGround({
	width,
	height,
	y,
	seed = 11,
}: {
	width: number;
	height: number;
	y: number;
	seed?: number;
}) {
	const random = seededRandom(seed);
	return (
		<>
			<path
				d={rollingPath({
					amplitude: 7,
					baseY: y + 3,
					bottom: height,
					random,
					step: 90,
					width,
				})}
				fill={XMAS.snow}
			/>
			<path
				d={rollingPath({
					amplitude: 16,
					baseY: y + (height - y) * 0.62,
					bottom: height,
					random,
					step: 160,
					width,
				})}
				fill={XMAS.snowShade}
			/>
		</>
	);
}
