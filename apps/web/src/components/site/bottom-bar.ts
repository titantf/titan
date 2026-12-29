/** Room under the bar for what floats in the corner, with a gap around it. */
const CORNER_ROOM = 60;

/** The party's bar lies in the corner too and lifts the rest (corner.css). */
const partyRoom = (root: HTMLElement) => {
	const style = getComputedStyle(root);
	const rem = (name: string) =>
		Number.parseFloat(style.getPropertyValue(name)) || 0;
	return (
		(rem("--party-lift") + rem("--party-room")) *
		Number.parseFloat(style.fontSize)
	);
};

/**
 * The `ref` of a bar that a page keeps at the bottom (`data-bottom-bar`): says
 * how tall it is, so what floats in the corner stands above it (corner.css).
 * Where the page has scrolled the bar higher than that, the corner is free and
 * they go back down: held above its usual place, they would lie on the bar.
 * The value then takes away the 0.5rem that corner.css adds. On the way there
 * they do not fit under the bar yet and stand higher above it.
 */
export function measureBottomBar(bar: HTMLDivElement) {
	const root = document.documentElement;
	let said = "";
	const measure = () => {
		const under = root.clientHeight - bar.getBoundingClientRect().bottom;
		const kept = Number.parseFloat(getComputedStyle(bar).bottom) || 0;
		const raised = under - kept;
		const room = CORNER_ROOM + partyRoom(root);
		let next = `${bar.offsetHeight}px`;
		if (raised > room) {
			next = "-0.5rem";
		} else if (raised > 4) {
			next = `${bar.offsetHeight + room}px`;
		}
		if (next !== said) {
			said = next;
			root.style.setProperty("--bottom-bar", next);
		}
	};
	const watch = new ResizeObserver(measure);
	watch.observe(bar);
	watch.observe(document.body);
	window.addEventListener("scroll", measure, { passive: true });
	window.addEventListener("resize", measure);
	return () => {
		watch.disconnect();
		window.removeEventListener("scroll", measure);
		window.removeEventListener("resize", measure);
		root.style.removeProperty("--bottom-bar");
	};
}
