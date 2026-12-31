import { scrollBehavior } from "@/lib/a11y";

/** Between the end of the board and the bet bar. */
const GAP = 8;

/**
 * The bet bar stays at the bottom of the window and can lie on the end of the
 * board, where a ball lands and the result is told. Called with a bet, and
 * when the bar gets higher at the end of a round.
 */
export function showBoard() {
	const board = document.querySelector("[data-solo-board]");
	const bar = document.querySelector("[data-table-bar]");
	if (!(board && bar)) {
		return;
	}
	const covered =
		board.getBoundingClientRect().bottom +
		GAP -
		bar.getBoundingClientRect().top;
	if (covered > 0) {
		window.scrollBy({ behavior: scrollBehavior(), top: covered });
	}
}
