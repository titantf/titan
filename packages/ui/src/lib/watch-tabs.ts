import { PHONE_QUERY } from "./phone";
import {
	barOf,
	barUnder,
	isShown,
	litOf,
	tabBeside,
	tabsOf,
} from "./slide-content";
import { type Drag, watchDrags } from "./slide-touch";
import {
	back,
	begin,
	finish,
	follow,
	leave,
	running,
	type Slide,
	setSide,
} from "./tab-slide";
import { stepsOf } from "./touch-gestures";

/*
 * What makes the tabs of the whole page slide on a phone (tab-slide.ts): a
 * finger that goes sideways over their content, and a tap on a tab.
 */

/** From this speed (px per ms) a finger that lets go turns the page. */
const FLICK = 0.3;

const isStill = () =>
	window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
	"lite" in document.documentElement.dataset;

/** The tab was left, and its new page is not here yet. */
const waits = (slide: Slide | null): slide is Slide =>
	Boolean(slide?.left && !slide.arrived);

/** A finger that let go turns the page, by its speed or how far it went. */
const turnsPage = (speed: number, moved: number, width: number) =>
	Math.abs(speed) > FLICK
		? Math.sign(speed) === Math.sign(moved)
		: Math.abs(moved) > width / 2;

/** A finger on the shape of a page that still loads: it can only go back. */
function dragBack(slide: Slide): Drag {
	let moved = 0;
	return {
		end: (speed, letGo) => {
			const goesBack = Math.sign(moved) === slide.dir;
			if (
				letGo &&
				goesBack &&
				slide === running() &&
				waits(slide) &&
				turnsPage(speed, moved, slide.width)
			) {
				litOf(slide.bar)?.click();
			}
		},
		move: (way) => {
			moved = way;
		},
	};
}

/** A finger on the content of a tab bar. */
function dragOf(target: Element): Drag | null {
	const held = running();
	if (waits(held)) {
		return held.stage.contains(target) ? dragBack(held) : null;
	}
	const bar = stepsOf(target) ? null : barUnder(target);
	if (!bar) {
		return null;
	}
	const still = isStill();
	const slide = still ? null : begin(bar);
	if (!(slide || still)) {
		return null;
	}
	let moved = 0;
	return {
		end: (speed, letGo) => {
			if (slide && slide !== running()) {
				return;
			}
			const goal = tabBeside(bar, -Math.sign(moved));
			const width = slide?.width ?? window.innerWidth;
			if (letGo && moved && goal && turnsPage(speed, moved, width)) {
				goal.click();
			}
			// Also when something stopped the press, such as unsaved changes.
			if (slide && slide === running() && !slide.left) {
				back(slide);
			}
		},
		move: (way) => {
			moved = way;
			if (slide && slide === running()) {
				follow(slide, way);
			}
		},
	};
}

/** A tab is pressed, by a finger or by the end of a drag. */
function onClick(e: MouseEvent) {
	const plain = !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);
	const bar = e.target instanceof Element ? barOf(e.target) : null;
	if (!(bar && plain) || e.defaultPrevented || isStill()) {
		return;
	}
	const tabs = tabsOf(bar);
	const goal = tabs.find((tab) => tab.contains(e.target as Element));
	const lit = litOf(bar);
	const held = running();
	if (goal && goal === lit && held?.bar === bar && waits(held)) {
		// Its link goes on to the page that is open, which stops the new one.
		back(held);
		return;
	}
	if (!(goal && lit) || goal === lit || !isShown(lit)) {
		return;
	}
	const dragged = held && !held.left && held.bar === bar && held.goal === goal;
	const slide = dragged ? held : begin(bar);
	if (!slide) {
		return;
	}
	if (!dragged) {
		setSide(slide, goal, Math.sign(tabs.indexOf(goal) - tabs.indexOf(lit)));
	}
	leave(slide);
	// A press that something stopped on its way changes nothing.
	let reached = false;
	window.addEventListener(
		"click",
		() => {
			reached = true;
		},
		{ once: true }
	);
	setTimeout(() => {
		if (!reached && slide === running() && !slide.arrived) {
			finish();
		}
	});
}

/** Makes the tabs of the whole page slide on a phone; returns what stops it. */
export function watchTabs(): () => void {
	const phone = window.matchMedia(PHONE_QUERY);
	const off = new AbortController();
	const { signal } = off;
	const stopDrags = watchDrags(dragOf);
	document.addEventListener(
		"click",
		(e) => {
			if (phone.matches) {
				onClick(e);
			}
		},
		{ capture: true, signal }
	);
	// A page that is zoomed in is moved to the side by a finger.
	window.visualViewport?.addEventListener(
		"resize",
		() => {
			document.documentElement.toggleAttribute(
				"data-zoomed",
				(window.visualViewport?.scale ?? 1) > 1.01
			);
		},
		{ signal }
	);
	return () => {
		stopDrags();
		off.abort();
		finish();
	};
}
