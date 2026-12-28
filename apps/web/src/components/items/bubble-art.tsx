import { HeartText } from "@/components/social/heart-text";

/**
 * The picture of a Chat Bubble item is the bubble itself: TF2's own callout
 * (a red rounded box with a cream edge, the phrase in white, a dark pointer
 * under it), drawn with the item's phrase. The game draws the callout red for
 * every team and its colour cannot be changed, so rarity never changes the
 * look (Designer, 1 Dec 2026).
 */
export const CALLOUT_RED = "#a3242a";
export const CALLOUT_EDGE = "#f3e6c4";
const POINTER = "#2a241e";
const MAX_LINE = 12;
const MAX_LINES = 3;
const SPACES = /\s+/;

/** Up to three lines of at most about twelve characters, cut with an ellipsis. */
export function bubbleLines(phrase: string): string[] {
	const words = phrase.trim().split(SPACES).filter(Boolean);
	const lines: string[] = [];
	let current = "";
	for (const word of words) {
		const next = current ? `${current} ${word}` : word;
		if (next.length <= MAX_LINE || !current) {
			current = next;
			continue;
		}
		lines.push(current);
		current = word;
	}
	if (current) {
		lines.push(current);
	}
	if (lines.length > MAX_LINES) {
		const kept = lines.slice(0, MAX_LINES);
		kept[MAX_LINES - 1] = `${kept[MAX_LINES - 1]}…`;
		return kept;
	}
	return lines.length > 0 ? lines : [""];
}

/** The callout with `phrase`, in a 128 unit frame (an item picture). */
export function BubbleArt({ phrase }: { phrase: string }) {
	const lines = bubbleLines(phrase);
	const longest = Math.max(...lines.map((line) => line.length), 1);
	const size = Math.max(9, Math.min(18, 92 / (longest * 0.56)));
	const height = lines.length * size * 1.15 + 20;
	const top = 54 - height / 2;
	return (
		<svg
			aria-label={phrase}
			className="size-full select-none"
			role="img"
			viewBox="0 0 128 128"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path
				d={`M56 ${top + height - 1} L64 ${top + height + 14} L72 ${top + height - 1} Z`}
				fill={POINTER}
			/>
			<rect
				fill={CALLOUT_RED}
				height={height}
				rx="10"
				stroke={CALLOUT_EDGE}
				strokeWidth="3"
				width="112"
				x="8"
				y={top}
			/>
			<text
				fill="#ffffff"
				fontFamily="var(--font-mona-sans), ui-sans-serif, system-ui"
				fontSize={size}
				fontWeight="700"
				textAnchor="middle"
				x="64"
				y={top + 10 + size * 0.9}
			>
				{lines.map((line, index) => (
					<tspan
						dy={index === 0 ? 0 : size * 1.15}
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed lines of one phrase, never reordered
						key={`${index}-${line}`}
						x="64"
					>
						<HeartText as="tspan">{line}</HeartText>
					</tspan>
				))}
			</text>
		</svg>
	);
}
