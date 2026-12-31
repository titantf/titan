// When a page of the Web speed workflow (web-speed.mjs) gets smooth. One count
// of a few seconds after the load says too little: that count came at another
// moment of the page's start each time (a load event at 8 s or at 14 s), and
// the same page had 20 frames a second in one run and 60 in the next.

/** So many pictures a second is smooth: 60, less a few that come late. */
const SMOOTH_FPS = 50;

/**
 * In the page, before its own code: the pictures of each second since the
 * page was asked for, when low performance mode came on, and when the site
 * asked a worker what draws 3D (renderer-name.ts, the only one it makes of
 * its own text) and had its answer. And what moved in each jump of the layout
 * that a reader sees (a shift of 0.05 or more), and what grew or shrank by
 * 200 px or more while the page was scrolled.
 */
export function recordFrames() {
	const seen = {
		answered: null,
		asked: null,
		counts: [],
		jumps: [],
		lite: null,
	};
	window.__frames = seen;
	const nameOf = (node) => {
		const el = node?.nodeType === 1 ? node : node?.parentElement;
		return el
			? `${el.localName} ${(el.getAttribute("class") ?? "").slice(0, 60)}`
			: "(gone)";
	};
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			if (entry.hadRecentInput || entry.value < 0.05) {
				continue;
			}
			const moved = entry.sources.map(
				({ currentRect: now, node, previousRect: was }) =>
					`${nameOf(node)} (top ${was.y.toFixed(0)} to ${now.y.toFixed(0)}, height ${was.height.toFixed(0)} to ${now.height.toFixed(0)})`
			);
			seen.jumps.push(
				`Jump at ${(entry.startTime / 1000).toFixed(1)} s, ${entry.value.toFixed(3)}, scrolled to about ${window.scrollY.toFixed(0)}: ${moved.join("; ")}`
			);
		}
	}).observe({ buffered: true, type: "layout-shift" });
	const PageWorker = window.Worker;
	window.Worker = class extends PageWorker {
		constructor(address, options) {
			super(address, options);
			if (seen.asked === null && String(address).startsWith("blob:")) {
				seen.asked = performance.now();
				const answer = () => {
					seen.answered ??= performance.now();
				};
				this.addEventListener("message", answer, { once: true });
				this.addEventListener("error", answer, { once: true });
			}
		}
	};
	const last = { heights: null, length: 0, scrolled: 0 };
	/** The innermost parts with another height than at the last look. */
	const grownParts = () => {
		const heights = new Map();
		for (const el of document.body.querySelectorAll("*")) {
			heights.set(el, el.getBoundingClientRect().height);
		}
		const was = last.heights;
		last.heights = heights;
		const changed = (el) =>
			Math.abs((heights.get(el) ?? 0) - (was?.get(el) ?? 0)) >= 200;
		return [...heights.keys()]
			.filter((el) => changed(el) && ![...el.children].some(changed))
			.slice(0, 8)
			.map(
				(el) =>
					`${nameOf(el)} in ${nameOf(el.parentElement)} (${was?.get(el)?.toFixed(0) ?? "new"} to ${heights.get(el).toFixed(0)})`
			);
	};
	/** From the first scroll on: a look at every part costs a slow phone time. */
	const watchLength = (now) => {
		const length = document.documentElement?.scrollHeight ?? 0;
		const scrolled = window.scrollY;
		if (scrolled > 0 && Math.abs(length - last.length) >= 200) {
			const parts = grownParts();
			seen.jumps.push(
				`Grew at ${(now / 1000).toFixed(1)} s, page ${last.length} to ${length} px long, scrolled ${last.scrolled.toFixed(0)} to ${scrolled.toFixed(0)}: ${parts.join("; ")}`
			);
		} else if (scrolled > 0 && last.heights === null) {
			grownParts();
		}
		last.length = length;
		last.scrolled = scrolled;
	};
	const step = (now) => {
		const second = Math.floor(now / 1000);
		seen.counts[second] = (seen.counts[second] ?? 0) + 1;
		watchLength(now);
		if (
			seen.lite === null &&
			document.documentElement?.hasAttribute("data-lite")
		) {
			seen.lite = now;
		}
		requestAnimationFrame(step);
	};
	requestAnimationFrame(step);
}

/** In the page, before it is scrolled: what was seen until now. */
export function framesUntilNow() {
	const { answered, asked, counts, lite } = window.__frames;
	const seconds = Math.floor(performance.now() / 1000);
	return {
		answered,
		asked,
		counts: Array.from({ length: seconds }, (_, at) => counts[at] ?? 0),
		lite,
	};
}

/** In the page, at the end: a line per jump and per change of length. */
export const jumpsUntilNow = () => window.__frames.jumps;

/**
 * The first second from which every second was smooth, in ms like the other
 * times; Infinity when the last one was not.
 */
export function smoothFrom(counts) {
	const lastSlow = counts.findLastIndex((frames) => frames < SMOOTH_FPS);
	return lastSlow === counts.length - 1
		? Number.POSITIVE_INFINITY
		: (lastSlow + 1) * 1000;
}

const secondsOf = (ms) =>
	ms === null ? "never" : `${(ms / 1000).toFixed(1)} s`;

/**
 * For the log: "0 12 60 60, low performance mode from 9.8 s, graphics card
 * asked 3.1 s, answered 9.7 s".
 */
export const framesLine = ({ answered, asked, counts, lite }) =>
	`${counts.join(" ")}, low performance mode from ${secondsOf(lite)}, graphics card asked ${secondsOf(asked)}, answered ${secondsOf(answered)}`;
