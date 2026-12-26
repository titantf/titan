import { prefersReducedMotion } from "@/lib/a11y";

/**
 * Scrolls to the party on the Play page, when this screen shows it there; a
 * phone and every other page have it behind the bar.
 */
export function scrollToPanel(): boolean {
	const panel = document.querySelector<HTMLElement>("[data-party-panel]");
	if (!panel?.offsetParent) {
		return false;
	}
	panel.scrollIntoView({
		behavior: prefersReducedMotion() ? "auto" : "smooth",
		block: "center",
	});
	return true;
}

let bar: (() => void) | null = null;
let asked = false;

/** To the player's party, on every page: its panel, else the bar opens it. */
export function showParty(): void {
	if (scrollToPanel()) {
		return;
	}
	if (bar) {
		bar();
	} else {
		// Just started: the bar comes with the party.
		asked = true;
	}
}

/** The bar's side of it. */
export function onShowParty(show: () => void): () => void {
	bar = show;
	if (asked) {
		asked = false;
		show();
	}
	return () => {
		bar = null;
	};
}
