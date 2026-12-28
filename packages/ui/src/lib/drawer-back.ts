import { PHONE_QUERY } from "./phone";

/**
 * Chrome on Android tells an open window that the player went Back, so the
 * window can close and the page stays. iPhones have nothing like it: there a
 * drawer closes by a tap outside, a pull or its button.
 */
interface BackWatcher {
	destroy: () => void;
	onclose: (() => void) | null;
}

/** Asked again this long after a Back the drawer did not close on: it asks first. */
const ASK_AGAIN_MS = 300;
/** Escape is a Back too, and the window has heard that key itself. */
const ESCAPE_MS = 500;

/**
 * On a phone, Back closes this drawer while it is open. Does nothing where the
 * browser cannot tell. Returns what stops it.
 */
export function closeOnBack(
	popup: HTMLElement,
	dismiss: () => void
): () => void {
	const Watcher = (window as { CloseWatcher?: new () => BackWatcher })
		.CloseWatcher;
	if (!Watcher) {
		return () => undefined;
	}
	let watcher: BackWatcher | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let escapeAt = Number.NEGATIVE_INFINITY;

	const isOpen = () => popup.hasAttribute("data-open");
	const stop = () => {
		clearTimeout(timer);
		watcher?.destroy();
		watcher = null;
	};
	const update = () => {
		if (!(isOpen() && window.matchMedia(PHONE_QUERY).matches)) {
			stop();
			return;
		}
		if (watcher) {
			return;
		}
		watcher = new Watcher();
		watcher.onclose = () => {
			// It is used up by one Back.
			watcher = null;
			if (isOpen() && performance.now() - escapeAt > ESCAPE_MS) {
				dismiss();
			}
			clearTimeout(timer);
			timer = setTimeout(update, ASK_AGAIN_MS);
		};
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Escape" && event.isTrusted) {
			escapeAt = performance.now();
		}
	};

	window.addEventListener("keydown", onKey, true);
	const seen = new MutationObserver(update);
	seen.observe(popup, { attributeFilter: ["data-open"] });
	update();
	return () => {
		window.removeEventListener("keydown", onKey, true);
		seen.disconnect();
		stop();
	};
}
