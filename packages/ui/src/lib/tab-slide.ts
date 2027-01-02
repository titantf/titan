import { type Look, lookAt, markOf, mix, viewOf } from "./slide-bar";
import {
	type Content,
	contentOf,
	keyOf,
	litOf,
	panelBeside,
	sameBar,
	scrollerOf,
	scrollsItself,
	tabBeside,
	tabsOf,
} from "./slide-content";
import {
	createDress,
	createLayer,
	drawCopy,
	drawShape,
	type Layer,
} from "./slide-layer";

/*
 * Tabs that slide on a phone (#6988), for every tab bar at once. The content
 * and the mark on the active tab follow the finger, with the next or previous
 * tab beside it, and a tap slides the same way.
 *
 * It only presses the tab, as a finger on it would: who changes the content,
 * and when, stays as it is. So a slide has two halves that may come at once or
 * seconds apart. `leave` sends a picture of the old content off and brings the
 * new panel in, or the shape of a page that still loads. `arrive` is called
 * when the page has the new tab lit: its content takes over where the slide is.
 * At rest nothing of it is left on the page.
 *
 * What a tab bar is, and its content: slide-content.ts. What starts a slide:
 * watch-tabs.ts.
 */

const MS = 320;
const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";
/** At the first and last tab the content moves this much less. */
const GIVE = 4;
/** A page that has not come after this long (ms) is not coming. */
const PATIENCE = 10_000;
/** Room over the tabs, and under tabs that stay on top, in px. */
const ABOVE = 8;
const BELOW = 24;

interface Side {
	drop: () => void;
	el: HTMLElement;
	/** It is the tab's own panel, and no shape of it. */
	real: boolean;
}

export interface Slide extends Content {
	arrived: boolean;
	bar: HTMLElement;
	/** 1: the next tab comes from the right, -1: the one before. */
	dir: number;
	dress: ReturnType<typeof createDress>;
	goal: HTMLElement | null;
	/** How high the content is now, and was at the start. */
	height: number;
	key: string;
	layer: Layer | null;
	/** The finger let go, or this is a tap. */
	left: boolean;
	moves: Animation[];
	observer?: MutationObserver;
	/** The picture of the old content, on its way out. */
	old: HTMLElement | null;
	rest: number;
	side: Side | null;
	timer?: ReturnType<typeof setTimeout>;
	/** Where the bar was scrolled to. */
	view: number | null;
	/** The key of the tab that was lit at the start. */
	was: string;
	width: number;
	/** How far the content is moved. */
	x: number;
}

const px = (value: number) => `${value}px`;
const along = (value: number) => `translateX(${px(value)})`;

let now: Slide | null = null;

/** The slide that runs; there is one at a time. */
export const running = () => now;

/** Ends a slide at once, and leaves the page as it is without it. */
export function finish() {
	const slide = now;
	now = null;
	if (!slide) {
		return;
	}
	clearTimeout(slide.timer);
	slide.observer?.disconnect();
	for (const move of slide.moves) {
		move.onfinish = null;
		move.cancel();
	}
	slide.dress.off();
	slide.side?.drop();
	slide.layer?.el.remove();
	delete slide.bar.dataset.sliding;
}

/** The content may be moved out of its box from now on, and is cut off there. */
function lift({ dress, stage }: Slide) {
	const { overflowX, overflowY, position } = getComputedStyle(stage);
	if (position === "static") {
		dress.wear(stage, { position: "relative" });
	}
	if (overflowX === "visible" || overflowX === "auto") {
		dress.wear(stage, {
			"overflow-x": overflowY === "visible" ? "clip" : "hidden",
		});
	}
}

export function begin(bar: HTMLElement): Slide | null {
	finish();
	const content = contentOf(bar);
	const [first] = content?.parts ?? [];
	if (!(content && first && litOf(bar))) {
		return null;
	}
	const height = first.offsetHeight;
	now = {
		...content,
		arrived: false,
		bar,
		dir: 0,
		dress: createDress(),
		goal: null,
		height,
		key: "",
		layer: null,
		left: false,
		moves: [],
		old: null,
		rest: height,
		side: null,
		view: null,
		was: keyOf(litOf(bar)),
		width: content.stage.clientWidth,
		x: 0,
	};
	bar.dataset.sliding = "";
	lift(now);
	return now;
}

/** How far the page is scrolled when new content starts at its top. */
function topOf({ bar, parts }: Slide) {
	const [first] = parts;
	const box = scrollerOf(first ?? bar);
	const edge =
		box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
	const at = bar.getBoundingClientRect();
	const top = first?.getBoundingClientRect().top ?? at.bottom;
	// Tabs that stay on top lie over the content of a scrolled page.
	const above = at.bottom <= top + 1 ? at.top - ABOVE : top - at.height - BELOW;
	return { box, top: Math.max(0, above - edge + box.scrollTop) };
}

/** Puts `goal` beside the content, where it comes from. */
export function setSide(slide: Slide, goal: HTMLElement | null, dir: number) {
	slide.side?.drop();
	Object.assign(slide, { dir, goal, key: keyOf(goal), side: null });
	const [first] = slide.parts;
	if (!(goal && first)) {
		return;
	}
	const at = first.getBoundingClientRect();
	const { box, top } = topOf(slide);
	const place = {
		left: at.left - slide.x,
		top: at.top + Math.max(0, box.scrollTop - top),
		width: at.width,
	};
	const own = panelBeside(slide.bar, goal);
	if (!own) {
		slide.layer ??= createLayer(slide.stage);
		const width = Math.max(
			...slide.parts.map((part) => part.getBoundingClientRect().width)
		);
		place.top = Math.max(place.top, slide.bar.getBoundingClientRect().bottom);
		const el = drawShape(slide.layer, goal.textContent ?? "", {
			...place,
			width,
		});
		slide.side = { drop: () => el.remove(), el, real: false };
		return;
	}
	const { drop, panel } = own;
	const dress = createDress();
	dress.wear(panel, {
		left: "0",
		margin: "0",
		position: "absolute",
		top: "0",
		transform: "none",
		width: px(place.width),
	});
	if (scrollsItself(first)) {
		dress.wear(panel, { height: px(slide.rest) });
	}
	const spot = panel.getBoundingClientRect();
	dress.wear(panel, {
		left: px(place.left - spot.left),
		top: px(place.top - spot.top),
	});
	slide.side = {
		drop: () => {
			dress.off();
			drop();
		},
		el: panel,
		real: true,
	};
}

/** Starts a move to where something rests; all of a slide end together. */
function play(slide: Slide, el: Element, frames: Keyframe[]) {
	const move = el.animate(frames, {
		duration: MS,
		easing: EASE,
		fill: "both",
	});
	const [first] = slide.moves;
	if (first?.startTime !== null && first?.startTime !== undefined) {
		move.startTime = first.startTime;
	}
	slide.moves.push(move);
	return move;
}

const shift = (slide: Slide, el: Element, from: number, to: number) =>
	play(slide, el, [{ transform: along(from) }, { transform: along(to) }]);

function playMark(slide: Slide, from: Look | null, to: Look | null) {
	const mark = markOf(slide.bar);
	if (mark && from && to) {
		play(slide, mark, [from, to]);
	}
}

/** Moves the content, the tab beside it and the mark along with the finger. */
export function follow(slide: Slide, way: number) {
	const { bar, dress, parts, width } = slide;
	const dir = way ? -Math.sign(way) : slide.dir;
	const goal = tabBeside(bar, dir);
	if (dir !== slide.dir) {
		setSide(slide, goal, dir);
	}
	slide.x = Math.max(-width, Math.min(width, goal ? way : way / GIVE));
	const share = Math.abs(slide.x) / width;
	for (const part of parts) {
		dress.wear(part, { transform: along(slide.x) });
	}
	if (slide.side) {
		slide.side.el.style.transform = along(slide.x + dir * width);
	}
	// A longer panel makes room for itself on the way in.
	const [panel] = parts;
	if (panel && slide.side?.real && !scrollsItself(panel)) {
		const needs = slide.side.el.offsetHeight;
		slide.height = Math.max(slide.rest, mix(slide.rest, needs, share));
		if (needs > slide.rest) {
			dress.wear(panel, { flex: "none", height: px(slide.height) });
		}
	}
	const mark = markOf(bar);
	const look = lookAt(bar, goal, share, dir);
	if (mark && look) {
		dress.wear(mark, look);
	}
	const view = goal && viewOf(bar, goal);
	if (view) {
		slide.view ??= view.box.scrollLeft;
		view.box.scrollTo({
			behavior: "instant",
			left: mix(slide.view, view.left, share),
		});
	}
}

/** The names take the colours of `lit` being the open tab. */
function light({ bar, dress, goal }: Slide, lit: HTMLElement | null) {
	if (!bar.matches("[data-tab-bar]")) {
		return;
	}
	for (const tab of [goal, litOf(bar)]) {
		if (tab) {
			const color = `var(--${tab === lit ? "" : "muted-"}foreground)`;
			dress.wear(tab, { color });
		}
	}
}

/** Where the content is now; its moves end there. */
function halt(slide: Slide, old: HTMLElement) {
	const at = new DOMMatrix(getComputedStyle(old).transform).m41;
	clearTimeout(slide.timer);
	slide.observer?.disconnect();
	for (const move of slide.moves) {
		move.onfinish = null;
		move.cancel();
	}
	slide.moves = [];
	return at;
}

/**
 * Everything goes back to where it was: the finger let go too early, or the
 * new page is not here yet and no longer wanted.
 */
export function back(slide: Slide) {
	const { bar, dir, goal, old, parts, side, view, width } = slide;
	const x = old ? halt(slide, old) : slide.x;
	if (!x) {
		finish();
		return;
	}
	slide.left = true;
	slide.arrived = true;
	if (old) {
		light(slide, litOf(bar));
	}
	const share = Math.abs(x) / width;
	const from = lookAt(bar, goal, share, dir);
	const moves = (old ? [old] : parts).map((el) => shift(slide, el, x, 0));
	if (side) {
		shift(slide, side.el, x + dir * width, dir * width);
	}
	playMark(slide, from, lookAt(bar, goal, 0, dir));
	const [panel] = parts;
	if (panel && slide.height > slide.rest) {
		play(slide, panel, [
			{ height: px(slide.height) },
			{ height: px(slide.rest) },
		]);
	}
	const seen = view === null ? null : viewOf(bar, bar);
	seen?.box.scrollTo({ behavior: "smooth", left: view ?? 0 });
	const [main] = moves;
	if (main) {
		main.onfinish = finish;
	}
}

/** Goes to the top of the new content, which takes its height on the way. */
function settle(slide: Slide, real: boolean) {
	const [panel] = slide.parts;
	const { box, top } = topOf(slide);
	const needs = panel?.offsetHeight ?? 0;
	if (real && panel && !scrollsItself(panel) && needs !== slide.height) {
		slide.dress.wear(panel, { flex: "none" });
		play(slide, panel, [{ height: px(slide.height) }, { height: px(needs) }]);
	}
	if (box.scrollTop > top) {
		box.scrollTo({ behavior: "instant", top });
	}
	slide.layer?.pin();
}

/** The same bar, drawn again by the new page: its mark goes on too. */
function carryMark(slide: Slide) {
	const { bar, was, width, x } = slide;
	const lit = litOf(bar);
	if (!lit) {
		return;
	}
	const old = tabsOf(bar).find((tab) => keyOf(tab) === was) ?? null;
	const share = 1 - Math.abs(x) / width;
	playMark(slide, lookAt(bar, old, share, 0), lookAt(bar, old, 0, 0));
	const view = viewOf(bar, lit);
	view?.box.scrollTo({ behavior: "instant", left: view.left });
}

/** The new tab is lit: its content goes on where the slide is now. */
function arrive() {
	const slide = now;
	const bar = slide && sameBar(slide.bar, slide.key);
	if (!(slide && bar)) {
		finish();
		return;
	}
	if (keyOf(litOf(bar)) !== slide.key) {
		return;
	}
	const before = slide.parts;
	const fresh = !slide.arrived;
	const real = slide.side?.real;
	if (fresh) {
		slide.arrived = true;
		slide.dress.off();
		slide.side?.drop();
		slide.side = null;
	}
	const content = contentOf(bar);
	if (!content) {
		finish();
		return;
	}
	const other = bar !== slide.bar;
	if (other || content.stage !== slide.stage || fresh) {
		delete slide.bar.dataset.sliding;
		bar.dataset.sliding = "";
		Object.assign(slide, { bar, ...content });
		lift(slide);
	}
	slide.parts = content.parts;
	if (fresh) {
		settle(slide, real ?? false);
	}
	if (slide.moves[0]?.playState === "finished") {
		finish();
		return;
	}
	const from = slide.x + slide.dir * slide.width;
	for (const part of slide.parts) {
		if (fresh || !before.includes(part)) {
			shift(slide, part, from, 0);
		}
	}
	if (other) {
		carryMark(slide);
	}
}

/** Sends the old content off and brings the new in, from where they are. */
export function leave(slide: Slide) {
	const { bar, dir, dress, goal, parts, side, width, x } = slide;
	slide.left = true;
	slide.layer ??= createLayer(slide.stage);
	const from = lookAt(bar, goal, Math.abs(x) / width, dir);
	const old = drawCopy(slide.layer, parts, x);
	slide.old = old;
	for (const part of parts) {
		dress.wear(part, { transform: "none", visibility: "hidden" });
	}
	const main = shift(slide, old, x, -dir * width);
	if (side) {
		shift(slide, side.el, x + dir * width, 0);
	}
	playMark(slide, from, lookAt(bar, goal, 1, dir));
	light(slide, goal);
	const view = goal && viewOf(bar, goal);
	if (view) {
		slide.view ??= view.box.scrollLeft;
		view.box.scrollTo({ behavior: "smooth", left: view.left });
	}
	main.onfinish = () => {
		if (slide.arrived) {
			finish();
		} else {
			slide.timer = setTimeout(finish, PATIENCE);
		}
	};
	slide.observer = new MutationObserver(arrive);
	slide.observer.observe(document.body, {
		attributeFilter: ["aria-current", "aria-selected"],
		attributes: true,
		childList: true,
		subtree: true,
	});
}
