import { SKULLET_BLOCK } from "@/components/site/skullet";

// The stack in container units (cqw: hundredths of the wallet's width).
/** Top of the first card; each next card sits one head strip lower. */
const FIRST = 6;
export const STEP = 8;
export const CARD_H = 62;

export const topOf = (index: number) => FIRST + STEP * index;

/**
 * The wallet while it loads: one plain block in its closed size. Skullet
 * keeps the colours of what it covers, so bars over the real cards showed as
 * torn grey shapes on them.
 */
export function PocketWalletBlock({ count }: { count: number }) {
	return (
		<div
			className="w-full rounded-2xl"
			style={{ aspectRatio: 100 / (topOf(count) + CARD_H - STEP) }}
			{...SKULLET_BLOCK}
		/>
	);
}
