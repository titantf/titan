/**
 * Keeps the keyboard's place on the page when a pressed button goes away: a
 * filter's cross, "Clear filters", "Reset". The browser drops the focus of a
 * removed (or disabled) button to the top of the page, and the next Tab starts
 * from there.
 */

const STOPS =
	"a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])";

/** The list behind a filter can take this long (ms) to change. */
const PATIENCE_MS = 5000;

/**
 * The stop to go to from the one at `at`: the nearest usable one before it, or
 * else after it. `ahead` looks after it first.
 */
export function nearestStop<T>(
	stops: readonly T[],
	at: number,
	usable: (stop: T) => boolean,
	ahead = false
): T | undefined {
	const before = stops.slice(0, at).reverse();
	const after = stops.slice(at + 1);
	return (ahead ? [...after, ...before] : [...before, ...after]).find(usable);
}

const canFocus = (el: HTMLElement) =>
	el.isConnected &&
	el.tabIndex >= 0 &&
	!el.matches(":disabled") &&
	!el.closest("[inert], [aria-hidden='true']") &&
	el.getClientRects().length > 0;

/**
 * Call first in the button's onClick. Only for a press with the keyboard (or a
 * screen reader): a mouse or a finger needs no focus, and on a phone a field
 * that takes it would open the keyboard. Leaves the focus alone where the
 * button stays, or where something else took it. Where the rest went away with
 * it (the last line of a cart), it goes to the first stop of what came instead.
 */
export function keepFocusNear(event: {
	currentTarget: HTMLElement;
	detail: number;
}): void {
	const button = event.currentTarget;
	if (event.detail !== 0 || document.activeElement !== button) {
		return;
	}
	const place =
		button.closest<HTMLElement>("[role='dialog'], main") ?? document.body;
	const stops = [...place.querySelectorAll<HTMLElement>(STOPS)];
	const at = stops.indexOf(button);
	const until = performance.now() + PATIENCE_MS;
	const look = () => {
		const active = document.activeElement;
		if (active && active !== document.body && active !== button) {
			return;
		}
		if (button.isConnected && !button.matches(":disabled")) {
			if (performance.now() < until) {
				requestAnimationFrame(look);
			}
			return;
		}
		// A disabled button is still there: go on from it, not back.
		const next =
			nearestStop(stops, at, canFocus, button.isConnected) ??
			[...place.querySelectorAll<HTMLElement>(STOPS)].find(canFocus);
		next?.focus();
	};
	requestAnimationFrame(look);
}

const isNew = (el: HTMLElement) =>
	canFocus(el) && !el.closest("[data-not-new]");

/** The first stop in the list that came after the ones in `before`. */
export function firstNew<T>(
	stops: readonly T[],
	before: ReadonlySet<T>,
	known: ReadonlySet<T>,
	usable: (stop: T) => boolean
): T | undefined {
	const from = stops.findLastIndex((stop) => before.has(stop));
	return stops.slice(from + 1).find((stop) => !known.has(stop) && usable(stop));
}

/**
 * The onFocus of "Load more", "Show more" and "Show all". The list may take
 * the button away while the keyboard is on it, after a press or because it
 * loaded on its own: the focus then goes to the first new thing in the list.
 * Leaves it alone where the button stays, or where something else took it.
 * Something that shows up beside the list ("Back to top") has `data-not-new`.
 */
export function goToNew(event: { currentTarget: HTMLElement }): void {
	const button = event.currentTarget;
	if (!button.matches(":focus-visible")) {
		return;
	}
	const place =
		button.closest<HTMLElement>("[role='dialog'], main") ?? document.body;
	const stopsNow = () => [...place.querySelectorAll<HTMLElement>(STOPS)];
	const stops = stopsNow();
	const known = new Set(stops);
	const before = new Set(stops.slice(0, stops.indexOf(button)));
	const watch = new MutationObserver(() => {
		const active = document.activeElement;
		if (active === button) {
			return;
		}
		if (button.isConnected || (active && active !== document.body)) {
			watch.disconnect();
			return;
		}
		const next = firstNew(stopsNow(), before, known, isNew);
		if (next) {
			watch.disconnect();
			next.focus();
		}
	});
	watch.observe(place, { childList: true, subtree: true });
}
