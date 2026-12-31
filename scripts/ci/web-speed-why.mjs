// Why a page is slow: the second half of the Web speed workflow
// (web-speed.mjs, `SPEED_WHY=1`). Two more loads of each page, watched by the
// browser's own profiler. The first says what the long tasks were spent on
// (scripts, styles, layout, paint), the same for the key presses at the end
// alone, which functions took the most time and where they are in the built
// files, which code made the browser work out styles and layout, what changed
// on the page's outermost parts (each such change can style the whole page once
// more), what the largest paint was, and what moved when the layout shifted,
// and what it downloaded (web-speed-net.mjs). The second says why the styles
// were worked out again (web-speed-restyle.mjs). Noting that makes every
// element that comes or goes many times as slow, so it has a load of its own
// and the times of the first stay true.
import { downloads, watchRequests } from "./web-speed-net.mjs";
import { RESTYLE_CATEGORY, restyleLines } from "./web-speed-restyle.mjs";

const CATEGORIES = [
	"devtools.timeline",
	"disabled-by-default-devtools.timeline",
	"disabled-by-default-devtools.timeline.stack",
];
/** A task of the page longer than this blocks it, in microseconds. */
const LONG_TASK = 50_000;
/** Microseconds between two looks of the profiler. */
const LOOK_EVERY = 1000;
const MOST = 12;
const MOST_ROOTS = 80;
/** The last changes of the page's length: the scroll comes after the load. */
const MOST_LENGTHS = 25;
/** The page itself is still coming in, in milliseconds. */
const SERVED_MS = 1500;

/** The largest entries of a map of milliseconds, as table rows. */
const largest = (times, most = MOST) =>
	[...times]
		.sort((a, b) => b[1] - a[1])
		.slice(0, most)
		.map(([name, ms]) => `| ${name} | ${ms.toFixed(0)} ms |`);

const add = (times, name, ms) => times.set(name, (times.get(name) ?? 0) + ms);

/** The timed events of the page's own thread: the busiest of the main ones. */
function pageEvents(events) {
	const threads = new Map();
	for (const event of events) {
		if (event.name === "thread_name" && event.args.name === "CrRendererMain") {
			threads.set(`${event.pid}:${event.tid}`, []);
		}
	}
	for (const event of events) {
		if (event.ph === "X") {
			threads.get(`${event.pid}:${event.tid}`)?.push(event);
		}
	}
	const busy = (list) => list.reduce((sum, { dur = 0 }) => sum + dur, 0);
	return [...threads.values()].sort((a, b) => busy(b) - busy(a))[0] ?? [];
}

/** What the long tasks were spent on, each event without the ones inside it. */
export function blockedBy(events) {
	const times = new Map();
	const open = [];
	const close = (until) => {
		while (open.length > 0 && open.at(-1).end <= until) {
			const { inner, long, name, dur } = open.pop();
			if (long) {
				add(times, name, (dur - inner) / 1000);
			}
		}
	};
	const sorted = pageEvents(events).sort(
		(a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0)
	);
	for (const { dur = 0, name, ts } of sorted) {
		close(ts);
		const around = open.at(-1);
		if (around) {
			around.inner += dur;
		}
		open.push({
			dur,
			end: ts + dur,
			inner: 0,
			long: around ? around.long : dur > LONG_TASK,
			name,
		});
	}
	close(Number.POSITIVE_INFINITY);
	return times;
}

/** The events from the task of the first key press on: what its answer cost. */
export function fromFirstKey(events) {
	const page = pageEvents(events);
	const key = page.find(
		({ args, name }) =>
			name === "EventDispatch" && args?.data?.type === "keydown"
	);
	if (!key) {
		return [];
	}
	const start = page
		.filter(({ dur = 0, ts }) => ts <= key.ts && ts + dur > key.ts)
		.reduce((first, { ts }) => Math.min(first, ts), key.ts);
	return events.filter(({ ph, ts }) => ph !== "X" || ts >= start);
}

/** `name file:line:column` of a place in the built files. */
const placeOf = ({ columnNumber, functionName, lineNumber, url = "" }) => {
	const file = url.split("/").at(-1);
	const place = file ? ` ${file}:${lineNumber}:${columnNumber}` : "";
	return `\`${functionName || "(no name)"}${place}\``;
};

/**
 * The times the browser worked out styles (how many elements) or the layout
 * (how many parts were due), each with the code that asked for it at once. No
 * code: the browser did it on its own for the next frame.
 */
export function styleAndLayout(events) {
	const page = pageEvents(events);
	const start = page.reduce(
		(first, { ts }) => Math.min(first, ts),
		Number.POSITIVE_INFINITY
	);
	return page
		.filter(({ name }) => name === "UpdateLayoutTree" || name === "Layout")
		.map(({ args = {}, dur = 0, name, ts }) => {
			const { dirtyObjects = 0, stackTrace = [] } = args.beginData ?? {};
			return {
				at: (ts - start) / 1_000_000,
				by: stackTrace.slice(0, 3).map(placeOf).join(" < ") || "the next frame",
				count: args.elementCount ?? dirtyObjects,
				ms: dur / 1000,
				what: name === "Layout" ? "Layout" : "Styles",
			};
		});
}

/** The same work, added up per kind and code: the most time first. */
export function perCaller(work) {
	const callers = new Map();
	for (const { by, count, ms, what } of work) {
		const key = `${what} | ${by}`;
		const sum = callers.get(key) ?? { count: 0, key, ms: 0, times: 0 };
		sum.count += count;
		sum.ms += ms;
		sum.times += 1;
		callers.set(key, sum);
	}
	return [...callers.values()].sort((a, b) => b.ms - a.ms);
}

/** Time per function, without the functions it called. */
export function functionTimes({ nodes, samples = [], timeDeltas = [] }) {
	const names = new Map(
		nodes.map(({ callFrame, id }) => {
			const { columnNumber, functionName, lineNumber, url } = callFrame;
			const file = url.split("/").at(-1);
			const place = file
				? ` ${file}:${lineNumber + 1}:${columnNumber + 1}`
				: "";
			return [id, `\`${functionName || "(no name)"}${place}\``];
		})
	);
	const times = new Map();
	for (const [i, id] of samples.entries()) {
		const name = names.get(id);
		if (name && !name.startsWith("`(idle)") && !name.startsWith("`(program)")) {
			add(times, name, (timeDeltas[i] ?? 0) / 1000);
		}
	}
	return times;
}

/**
 * In the page, before its own code: each layout shift and what it moved, how
 * long the page was and where it stood each time its length changed, and each
 * paint that was the largest so far.
 */
export function recordPage() {
	const shifts = [];
	const paints = [];
	const lengths = [];
	window.__shifts = shifts;
	window.__lengths = lengths;
	const measure = () => {
		const root = document.documentElement;
		const length = root?.scrollHeight ?? 0;
		const change = length - (lengths.at(-1)?.length ?? 0);
		if (Math.abs(change) >= 100) {
			lengths.push({
				at: performance.now(),
				change,
				length,
				lite: root.hasAttribute("data-lite"),
				top: window.scrollY,
			});
		}
		requestAnimationFrame(measure);
	};
	requestAnimationFrame(measure);
	window.__paints = paints;
	const nameOf = (node) => {
		const el = node?.nodeType === 1 ? node : node?.parentElement;
		if (!el) {
			return "(gone)";
		}
		const classes = String(el.getAttribute("class") ?? "").slice(0, 60);
		return `${el.tagName.toLowerCase()} ${classes}`.trim();
	};
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			shifts.push({
				at: entry.startTime,
				moved: (entry.sources ?? []).slice(0, 3).map((source) => {
					const { currentRect: now, previousRect: before } = source;
					return `${nameOf(source.node)} (top ${before.y.toFixed(0)} to ${now.y.toFixed(0)}, height ${before.height.toFixed(0)} to ${now.height.toFixed(0)})`;
				}),
				value: entry.value,
			});
		}
	}).observe({ buffered: true, type: "layout-shift" });
	new PerformanceObserver((list) => {
		for (const { element, size, startTime, url } of list.getEntries()) {
			paints.push({ at: startTime, size, url, what: nameOf(element) });
		}
	}).observe({ buffered: true, type: "largest-contentful-paint" });
}

/**
 * In the page, before its own code: every change on `<html>`, `<head>` and
 * `<body>` themselves, and every font that came in.
 */
export function recordRoots() {
	const changes = [];
	window.__roots = changes;
	const note = (what) => changes.push({ at: performance.now(), what });
	const textOf = (value) => String(value ?? "(none)").slice(0, 90);
	const nameOf = (node) => {
		if (node.nodeType !== 1) {
			return node.nodeName;
		}
		const from = node.getAttribute("href") ?? node.getAttribute("src") ?? "";
		const classes = node.getAttribute("class") ?? "";
		return `${node.localName} ${node.id} ${classes} ${from.split("/").at(-1)}`
			.replaceAll(/\s+/g, " ")
			.trim()
			.slice(0, 90);
	};
	const watch = new MutationObserver((records) => {
		for (const record of records) {
			const { addedNodes, attributeName, oldValue, removedNodes, target } =
				record;
			if (attributeName) {
				const now = target.getAttribute(attributeName);
				if (now !== oldValue) {
					note(
						`${target.localName} ${attributeName}: ${textOf(oldValue)} to ${textOf(now)}`
					);
				}
			}
			for (const node of addedNodes) {
				note(`${target.nodeName.toLowerCase()} + ${nameOf(node)}`);
				if (target === document.documentElement) {
					follow(node);
				}
			}
			for (const node of removedNodes) {
				note(`${target.nodeName.toLowerCase()} - ${nameOf(node)}`);
			}
		}
	});
	const follow = (node) =>
		watch.observe(node, {
			attributeOldValue: true,
			attributes: true,
			childList: true,
		});
	const start = () => {
		follow(document.documentElement);
		for (const part of document.documentElement.children) {
			follow(part);
		}
	};
	if (document.documentElement) {
		start();
	} else {
		new MutationObserver((_, first) => {
			if (document.documentElement) {
				first.disconnect();
				start();
			}
		}).observe(document, { childList: true });
	}
	document.fonts.addEventListener("loadingdone", ({ fontfaces }) => {
		for (const { family, style, weight } of fontfaces) {
			note(`font ${family} ${weight} ${style}`);
		}
	});
}

/**
 * The events while `work` runs. A release can load the page again in the middle
 * of it: a trace that stayed open then would fail every part after this one.
 */
async function traced({ browser, categories, page, work }) {
	await browser.startTracing(page, { categories });
	let trace;
	try {
		await work();
	} finally {
		trace = await browser.stopTracing();
	}
	return JSON.parse(trace.toString()).traceEvents;
}

/** Watches one load, which `visit` makes, and returns Markdown lines. */
export async function watchLoad({ browser, cdp, page, title, visit }) {
	await page.addInitScript(recordPage);
	await page.addInitScript(recordRoots);
	const requests = watchRequests(cdp);
	await cdp.send("Profiler.enable");
	await cdp.send("Profiler.setSamplingInterval", { interval: LOOK_EVERY });
	let profile;
	const traceEvents = await traced({
		browser,
		categories: CATEGORIES,
		page,
		work: async () => {
			await cdp.send("Profiler.start");
			await visit();
			({ profile } = await cdp.send("Profiler.stop"));
		},
	});
	const { lengths, paints, roots, shifts } = await page.evaluate(() => ({
		lengths: window.__lengths,
		paints: window.__paints,
		roots: window.__roots,
		shifts: window.__shifts,
	}));
	const moved = shifts
		.filter(({ value }) => value >= 0.005)
		.sort((a, b) => b.value - a.value)
		.slice(0, 6)
		.map(
			({ at, moved: what, value }) =>
				`| ${(at / 1000).toFixed(1)} s | ${value.toFixed(3)} | ${what.join("<br>").replaceAll("|", "\\|")} |`
		);
	const work = styleAndLayout(traceEvents);
	return [
		"",
		`### ${title}`,
		"",
		"| In long tasks | Time |",
		"| --- | --- |",
		...largest(blockedBy(traceEvents)),
		"",
		"| In long tasks of the key presses | Time |",
		"| --- | --- |",
		...largest(blockedBy(fromFirstKey(traceEvents))),
		"",
		"| Function | Time |",
		"| --- | --- |",
		...largest(functionTimes(profile), 20),
		"",
		"| Work | Asked for by | Times | Elements | Time |",
		"| --- | --- | --- | --- | --- |",
		...perCaller(work)
			.slice(0, MOST)
			.map(
				({ count, key, ms, times }) =>
					`| ${key} | ${times} | ${count} | ${ms.toFixed(0)} ms |`
			),
		"",
		"| Longest at | Work | Asked for by | Elements | Time |",
		"| --- | --- | --- | --- | --- |",
		...work
			.sort((a, b) => b.ms - a.ms)
			.slice(0, MOST)
			.map(
				({ at, by, count, ms, what }) =>
					`| ${at.toFixed(1)} s | ${what} | ${by} | ${count} | ${ms.toFixed(0)} ms |`
			),
		"",
		"| Changed at | On the page's outermost parts |",
		"| --- | --- |",
		...roots
			// What the served page itself brings comes in before its code runs.
			.filter(({ at }) => at > SERVED_MS)
			.slice(0, MOST_ROOTS)
			.map(
				({ at, what }) =>
					`| ${(at / 1000).toFixed(1)} s | ${what.replaceAll(/[|\n]/g, " ")} |`
			),
		"",
		"| Largest paint so far at | Size | What |",
		"| --- | --- | --- |",
		...paints
			.slice(-8)
			.map(({ at, size, url, what }) =>
				`| ${(at / 1000).toFixed(1)} s | ${size} | ${what} ${url.slice(0, 120)} |`.replaceAll(
					"\n",
					" "
				)
			),
		"",
		"| Layout shift at | Size | Moved |",
		"| --- | --- | --- |",
		...moved,
		"",
		"| Page length changed at | By | To | Scrolled to | Low performance mode |",
		"| --- | --- | --- | --- | --- |",
		...lengths
			.slice(-MOST_LENGTHS)
			.map(
				({ at, change, length, lite, top }) =>
					`| ${(at / 1000).toFixed(1)} s | ${change} px | ${length} px | ${top.toFixed(0)} px | ${lite ? "on" : "off"} |`
			),
		...downloads(requests(), paints.at(-1)?.url),
	];
}

/** Watches one more load only for why styles were worked out again. */
export async function watchStyles({ browser, page, visit }) {
	const traceEvents = await traced({
		browser,
		categories: ["devtools.timeline", RESTYLE_CATEGORY],
		page,
		work: visit,
	});
	return restyleLines(traceEvents, pageEvents(traceEvents));
}
