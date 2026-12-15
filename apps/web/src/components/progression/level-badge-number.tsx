// The number drawn on a level badge (level-badge.tsx): the level with its
// thousands commas, in a type size that still fits the badge.
import { formatNumber } from "@/lib/format";

/** Type size for the number as shown, commas included ("11,756" is six). */
const numberSize = (shown: string) => {
	const chars = shown.length;
	if (chars <= 2) {
		return 17;
	}
	if (chars === 3) {
		return 14;
	}
	return chars <= 5 ? 11.5 : 9.5;
};

export function LevelNumber({
	level,
	y,
	outline,
}: {
	level: number;
	y: number;
	outline: string;
}) {
	const shown = formatNumber(level);
	return (
		<text
			fill="white"
			fontFamily="var(--font-display), system-ui, sans-serif"
			fontSize={numberSize(shown)}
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
			{shown}
		</text>
	);
}
