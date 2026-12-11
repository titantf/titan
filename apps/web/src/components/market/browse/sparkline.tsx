import { cn } from "@hype/ui/lib/utils";

const WIDTH = 56;
const HEIGHT = 20;
const PAD = 2;

/** Points of the line in the box, oldest left. A flat series runs mid-height. */
export function sparkPoints(values: readonly number[]): string {
	const min = Math.min(...values);
	const max = Math.max(...values);
	const span = max - min;
	const step = (WIDTH - PAD * 2) / Math.max(values.length - 1, 1);
	return values
		.map((value, i) => {
			const x = PAD + i * step;
			const y =
				span === 0
					? HEIGHT / 2
					: PAD + (1 - (value - min) / span) * (HEIGHT - PAD * 2);
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
}

/** Where the price went from the first to the last point. */
export function sparkTrend(values: readonly number[]): "up" | "down" | "flat" {
	const first = values[0] ?? 0;
	const last = values.at(-1) ?? 0;
	if (last > first) {
		return "up";
	}
	return last < first ? "down" : "flat";
}

const TREND = {
	down: { tone: "text-destructive", word: "Price went down" },
	flat: { tone: "text-muted-foreground", word: "Price held" },
	up: { tone: "text-success", word: "Price went up" },
} as const;

/**
 * The daily median sale price of the last days as a small line. Drawn only
 * with two points or more. The direction is in the line's shape and in words
 * for screen readers, never in the colour alone.
 */
export function Sparkline({
	values,
	days,
	className,
}: {
	values: readonly number[];
	/** How many days the series covers ("over 7 days"). */
	days: number;
	className?: string;
}) {
	if (values.length < 2) {
		return null;
	}
	const { tone, word } = TREND[sparkTrend(values)];
	return (
		<svg
			aria-label={`${word} over the last ${days} days`}
			className={cn("shrink-0", tone, className)}
			height={HEIGHT}
			role="img"
			viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
			width={WIDTH}
		>
			<polyline
				fill="none"
				points={sparkPoints(values)}
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth="1.75"
			/>
		</svg>
	);
}
