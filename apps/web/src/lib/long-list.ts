import { isLite } from "@/lib/a11y";

/** The cards that low performance mode always draws (`lite.css`). */
const DRAWN = 12;

/** The heights a list had when its page was left, by the page's path. */
const left = new Map<string, { heights: number[]; width: number }>();

const heightsOf = (cards: readonly Element[]): number[] =>
	cards.map((card) => (card instanceof HTMLElement ? card.offsetHeight : 0));

/**
 * The `ref` of a long list of cards (`data-long-list="cards"`). Low
 * performance mode doesn't draw the cards off the screen and needs a height
 * for them. This gives it the height of the list's own first cards: with one
 * guess for every list, the page was far too short when you came back to it.
 * A few cards are higher than the first ones, which adds up over hundreds, so
 * a list also keeps its heights when you leave it: Back then ends at the card
 * you opened (#5979).
 */
export function longList(list: HTMLElement | null): (() => void) | undefined {
	if (!(list && isLite())) {
		return;
	}
	const cards = Array.from(list.children);
	const heights = heightsOf(cards.slice(0, DRAWN)).filter(
		(height) => height > 0
	);
	if (heights.length > 0) {
		const sum = heights.reduce((total, height) => total + height, 0);
		list.style.setProperty(
			"--long-card",
			`${Math.round(sum / heights.length)}px`
		);
	}
	const page = window.location.pathname;
	const before = left.get(page);
	if (
		before?.width === list.offsetWidth &&
		before.heights.length === cards.length
	) {
		for (const [index, card] of cards.entries()) {
			const height = before.heights[index];
			if (height && card instanceof HTMLElement) {
				card.style.setProperty(
					"contain-intrinsic-block-size",
					`auto ${height}px`
				);
			}
		}
	}
	return () => {
		left.set(page, {
			heights: heightsOf(Array.from(list.children)),
			width: list.offsetWidth,
		});
	};
}
