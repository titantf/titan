// When a player has read a "New" badge: a second on the screen of a page they
// look at. Browser only.

const READ_MS = 1000;

/** Calls `read` once `el` was on the screen for a second. Answers the undo. */
export function whenRead(el: Element, read: () => void): () => void {
	if (typeof IntersectionObserver === "undefined") {
		return () => undefined;
	}
	let timer: number | undefined;
	const wait = () => {
		window.clearTimeout(timer);
		timer = window.setTimeout(() => {
			if (document.hidden) {
				wait();
				return;
			}
			observer.disconnect();
			read();
		}, READ_MS);
	};
	const observer = new IntersectionObserver((entries) => {
		if (entries.at(-1)?.isIntersecting) {
			wait();
		} else {
			window.clearTimeout(timer);
		}
	});
	observer.observe(el);
	return () => {
		window.clearTimeout(timer);
		observer.disconnect();
	};
}
