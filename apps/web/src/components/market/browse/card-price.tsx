import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";

const NARROW = /[\s.,:'’]/;
const DIGIT = /[\d$]/;
/** The first character after the Latin ones: from here on, one em each. */
const AFTER_LATIN = "\u0250";

/**
 * The width of one character of the display font at its heaviest, in em, with
 * room to spare: some browsers round each one to a whole pixel.
 */
function charEm(char: string): number {
	if (NARROW.test(char)) {
		return 0.32;
	}
	if (DIGIT.test(char)) {
		return 0.75;
	}
	return char < AFTER_LATIN ? 0.8 : 1;
}

/** The coin is 1em wide and the gap after it 0.25em. */
const COIN_EM = 1.25;

/** How wide a card's strong line is, in em of its own text size. */
export function lineEm(text: string, credits: boolean): number {
	const words = [...text].reduce((sum, char) => sum + charEm(char), 0);
	return Number((words + (credits ? COIN_EM : 0)).toFixed(2));
}

const SIZES = {
	grid: "text-[length:min(1.5rem,calc(100cqi/var(--line-em)))]",
	shelf: "text-[length:min(1.125rem,calc(100cqi/var(--line-em)))]",
};

/**
 * The strong line of a market card: a price with its coin, or words ("For
 * items", "12 sales"). A line too long for the card gets smaller until it fits:
 * cut, "$130.00" read as "$13...". Its parent is the `@container`.
 */
export function CardPrice({
	value,
	credits,
	size,
}: {
	value: string;
	/** The value is in credits: the coin goes before it. */
	credits: boolean;
	size: keyof typeof SIZES;
}) {
	return (
		<p
			className={cn(
				SIZES[size],
				"flex items-center gap-[0.25em] font-display font-extrabold uppercase tabular-nums leading-none"
			)}
			style={{ "--line-em": lineEm(value, credits) } as CSSProperties}
		>
			{credits ? <CreditsIcon className="size-[1em] scale-100" /> : null}
			<span className="truncate">{value}</span>
			{credits ? <span className="sr-only"> credits</span> : null}
		</p>
	);
}
