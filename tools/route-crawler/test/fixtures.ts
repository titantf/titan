// Shared page fixtures of the crawler tests.

/** A main text long enough to count as real content. */
export const LONG =
	"Top players by score, level, KDR and battle pass progress here.";

/** A site page whose <main> holds `main`, with `extra` after it (streamed parts). */
export const page = (main: string, extra = "") =>
	`<html><body><nav>Menu</nav><main id="main">${main}</main>${extra}</body></html>`;
