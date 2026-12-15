import { cn } from "@hype/ui/lib/utils";

const WIDTH = 120;
const HEIGHT = 36;
const PAD = 2;

/**
 * A small balance line: one point per day, oldest first. Decorative (the
 * numbers next to it carry the meaning), so it is hidden from screen
 * readers; give the tile an `sr-only` sentence instead. A flat series draws
 * a level line.
 */
export function Sparkline({
	series,
	className,
}: {
	series: number[];
	className?: string;
}) {
	if (series.length < 2) {
		return null;
	}
	const min = Math.min(...series);
	const max = Math.max(...series);
	const span = max - min;
	const step = (WIDTH - PAD * 2) / (series.length - 1);
	const points = series.map((value, i) => {
		const x = PAD + i * step;
		const y =
			span === 0
				? HEIGHT / 2
				: PAD + (1 - (value - min) / span) * (HEIGHT - PAD * 2);
		return [Number(x.toFixed(2)), Number(y.toFixed(2))] as const;
	});
	const line = points.map(([x, y]) => `${x},${y}`).join(" ");
	const area = `${PAD},${HEIGHT} ${line} ${WIDTH - PAD},${HEIGHT}`;
	return (
		<svg
			aria-hidden="true"
			className={cn("h-9 w-full text-brand-text", className)}
			preserveAspectRatio="none"
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
		>
			<polygon className="fill-brand/15" points={area} />
			<polyline
				fill="none"
				points={line}
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.5"
				vectorEffect="non-scaling-stroke"
			/>
		</svg>
	);
}
