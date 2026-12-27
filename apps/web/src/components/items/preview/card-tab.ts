// Tab goes from an item to the buttons of its open card (#2037). The card is at
// the end of the page, so without this the keyboard never reaches it. Only a
// card with the CARD_TAB mark takes the focus: its Inspect button. Tab past the
// card's last button goes on from the item, Shift+Tab goes back to the item.

/** Marks the first button Tab goes to in the card. */
export const CARD_TAB = "data-card-tab";

const STOPS =
	"a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])";
const OPEN = "[data-popup-open]";

/** Whether the open card is of a picture in `host`. */
const cardIsOf = (host: HTMLElement) =>
	host.matches(OPEN) || host.querySelector(OPEN) !== null;

/**
 * Ends the listening of the item that last sent the focus into the card. All
 * items share one card, so there is one of these for the page: an item from
 * before that still listened took the focus back, and Tab went round between
 * two items for ever.
 */
let inside: AbortController | undefined;

/**
 * Lets Tab go from `host`, the tile of an item picture, into its card. Returns
 * the clean-up.
 */
export function tabIntoCard(
	host: HTMLElement,
	findCard: () => HTMLElement | null
): () => void {
	const listening = new AbortController();
	let own: AbortController | undefined;
	const enter = (card: HTMLElement, first: HTMLElement) => {
		inside?.abort();
		const visit = new AbortController();
		inside = visit;
		own = visit;
		const { signal } = visit;
		const backToItem = () => {
			visit.abort();
			host.focus();
		};
		card.addEventListener(
			"keydown",
			(event) => {
				if (event.key === "Escape") {
					// The card closes on it: the focus stays on the page.
					backToItem();
				}
				if (event.key !== "Tab") {
					return;
				}
				if (event.shiftKey) {
					if (event.target === first) {
						event.preventDefault();
						backToItem();
					}
					return;
				}
				const last = [...card.querySelectorAll(STOPS)].at(-1);
				if (event.target === last) {
					// The browser takes this Tab on from the item.
					backToItem();
				}
			},
			{ signal }
		);
		card.addEventListener(
			"click",
			(event) => {
				// A key press: a window it opens gives the focus back to the item.
				if (event.detail === 0) {
					backToItem();
				}
			},
			{ capture: true, signal }
		);
		first.focus();
	};
	host.addEventListener(
		"keydown",
		(event) => {
			const { altKey, ctrlKey, key, metaKey, shiftKey, target } = event;
			if (key !== "Tab" || altKey || ctrlKey || metaKey || shiftKey) {
				return;
			}
			const card = target === host && cardIsOf(host) ? findCard() : null;
			const first = card?.querySelector<HTMLElement>(`[${CARD_TAB}]`);
			if (card && first) {
				event.preventDefault();
				enter(card, first);
			}
		},
		{ signal: listening.signal }
	);
	return () => {
		listening.abort();
		own?.abort();
	};
}
