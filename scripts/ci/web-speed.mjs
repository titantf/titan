// Speed numbers of live titan.tf pages (the Web speed workflow,
// .github/workflows/web-speed.yml), signed out, on two slow devices: a phone
// (6x slower processor, slow 4G) and a weak PC (4x slower processor, 10
// Mbit/s). No graphics card in either: the browser draws in software. The slow
// line is a proxy (web-speed-line.mjs): numbers from before 28 Dec 2026 came
// from Chrome's own and do not compare. Runs in the Playwright image, no repo
// install.
//
// `SPEED_PAGES`: paths on titan.tf or full ma.titan.tf addresses, split by
// spaces; `/u/first` is the profile of the first player on the leaderboards,
// whose name and number are in no log or table. `SPEED_MODES`: the low performance modes to load them in (#1646):
// "auto" is a player's first visit, where the site itself turns it on for a
// weak device; "off" and "on" are a player's own pick. With "off" the 3D is
// drawn in software, which no real phone does. Each number is the median of
// `SPEED_RUNS` fresh loads. Prints a Markdown table and writes it to
// `GITHUB_STEP_SUMMARY`. `SPEED_WHY=1` adds, per page, what kept it busy
// (web-speed-why.mjs). `SPEED_WITHOUT`: files to leave out, as patterns such as
// `*.woff2`, to learn what the page gains without them. The frame rates go with
// the machine GitHub gives (the same page: 6 fps on one, 54 on another), so its
// processor is under the table. `SPEED_STYLE`: CSS to try. Each page is then
// loaded in turns as it is and with these rules added, both on this machine: the
// two rows show what the rules change. "Smooth from" is the second from which the
// page kept 50 frames a second or more until it was scrolled. "Frames, still" is
// counted from 20 s on since 29 Dec 2026: older numbers of it do not compare.
import { appendFileSync } from "node:fs";
import { cpus } from "node:os";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script in the Playwright image; the repo never does
import { chromium } from "playwright-core";

import {
	framesLine,
	framesUntilNow,
	jumpsUntilNow,
	recordFrames,
	smoothFrom,
} from "./web-speed-frames.mjs";
import { slowLine } from "./web-speed-line.mjs";
import { watchLoad, watchStyles } from "./web-speed-why.mjs";

const WORDS = /[\s,]+/;
const PAGE = /^(?:https:\/\/ma\.titan\.tf)?\/[\w\-/?=&.%]*$/;
const PATTERN = /^[\w\-/.*:]+$/;
const GIT_BASH_ROOT = /(?<!\S)[A-Z]:\/(?:Program Files\/)?Git\//g;
const GIT_BASH_DRIVE = /(?<!\S)([A-Z]):\//g;
const SITE = "https://titan.tf";
const FIRST_PROFILE = "/u/first";
const PROFILE_LINK = /href="(\/u\/\d+)"/;
const PLAYER_NUMBER = /\d{17}/g;
let firstProfile = "";
const addressOf = (page) => {
	const path = page === FIRST_PROFILE ? firstProfile : page;
	return path.startsWith("/") ? `${SITE}${path}` : path;
};
const withoutPlayers = (text) => text.replaceAll(PLAYER_NUMBER, "(player)");
const wordsOf = (text) => (text ?? "").split(WORDS).filter(Boolean);
/**
 * Git Bash on Windows rewrites a path before `gh` sends it: `/shop` arrives as
 * `C:/Program Files/Git/shop` and `/u/1` as `U:/1`. This gives the path back.
 */
const sitePaths = (text) =>
	text
		.replace(GIT_BASH_ROOT, "/")
		.replace(GIT_BASH_DRIVE, (_, letter) => `/${letter.toLowerCase()}/`);

const pages = wordsOf(sitePaths(process.env.SPEED_PAGES ?? ""));
const modes = wordsOf(process.env.SPEED_MODES);
const runs = Number(process.env.SPEED_RUNS || 3);
const without = wordsOf(process.env.SPEED_WITHOUT);
const style = process.env.SPEED_STYLE ?? "";
/** What each page is loaded with, in turns: nothing, then the CSS to try. */
const extras = style ? ["", style] : [""];

if (pages.length === 0 || !pages.every((path) => PAGE.test(path))) {
	console.error(
		"SPEED_PAGES must be paths on titan.tf or ma.titan.tf addresses, such as / /shop https://ma.titan.tf/"
	);
	process.exit(64);
}
if (
	modes.length === 0 ||
	!modes.every((mode) => ["auto", "off", "on"].includes(mode))
) {
	console.error('SPEED_MODES must be "auto", "off", "on" or several');
	process.exit(64);
}

if (!without.every((pattern) => PATTERN.test(pattern))) {
	console.error("SPEED_WITHOUT must be patterns such as *.woff2 */art/drawn/*");
	process.exit(64);
}

if (pages.includes(FIRST_PROFILE)) {
	const boards = await (await fetch(`${SITE}/leaderboards`)).text();
	firstProfile = PROFILE_LINK.exec(boards)?.[1] ?? "";
	if (!firstProfile) {
		console.error("The leaderboards show no player to measure a profile of");
		process.exit(1);
	}
}

const MBIT = 125_000;
const DEVICES = [
	{
		cpu: 6,
		down: 1.6 * MBIT,
		height: 844,
		latency: 150,
		name: "Slow phone",
		phone: true,
		width: 390,
	},
	{
		cpu: 4,
		down: 10 * MBIT,
		height: 768,
		latency: 40,
		name: "Weak PC",
		phone: false,
		width: 1366,
	},
];
/** Tab presses at the end: a real key, on every page, that changes nothing. */
const PRESSES = 3;
/** How long the page is watched after its load: once still, once scrolled. */
const WATCH_MS = 5000;
/** Since the page was asked for: the slow phone has started by then. */
const STARTED_MS = 20_000;
const NO_PAINT = { at: 0, what: "" };

/**
 * In the page, before its own code: every paint that was the largest so far
 * (`spoken`: inside a live region, such as a merchant's remark seconds after
 * the page is there, which is not the page's own load), the long tasks, the
 * layout shift (CLS: the worst burst of shifts, at most 5 s long with less
 * than 1 s between two) and the slowest answer to a key press. Shifts from the
 * first key on (`pressAt`) count apart: Tab opens the rail and the page gives
 * way to it, which a slow device does later than the half second after a key
 * that the browser leaves out.
 */
function recordPaints() {
	const seen = {
		blocked: 0,
		paints: [],
		press: 0,
		pressAt: Number.MAX_VALUE,
		pressShift: 0,
		shift: 0,
	};
	const burst = { last: 0, part: "shift", start: 0, sum: 0 };
	window.__speed = seen;
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			const { localName, textContent } = entry.element ?? {};
			// Not className: an SVG element has an object there.
			const [name] = (entry.element?.getAttribute("class") ?? "").split(" ");
			const file = entry.url.split("?")[0].split("/").at(-1);
			seen.paints.push({
				at: entry.startTime,
				size: entry.size,
				spoken: Boolean(entry.element?.closest("[role=status], [aria-live]")),
				text: file ? "" : (textContent ?? "").trim().slice(0, 40),
				what: [localName, name, file].filter(Boolean).join(" "),
			});
		}
	}).observe({ buffered: true, type: "largest-contentful-paint" });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			seen.blocked += Math.max(0, entry.duration - 50);
		}
	}).observe({ buffered: true, type: "longtask" });
	new PerformanceObserver((list) => {
		for (const { hadRecentInput, startTime, value } of list.getEntries()) {
			if (hadRecentInput) {
				continue;
			}
			const part = startTime < seen.pressAt ? "shift" : "pressShift";
			if (
				part !== burst.part ||
				startTime - burst.last >= 1000 ||
				startTime - burst.start >= 5000
			) {
				burst.part = part;
				burst.start = startTime;
				burst.sum = 0;
			}
			burst.last = startTime;
			burst.sum += value;
			seen[part] = Math.max(seen[part], burst.sum);
		}
	}).observe({ buffered: true, type: "layout-shift" });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) {
			if (entry.interactionId) {
				seen.press = Math.max(seen.press, entry.duration);
			}
		}
	}).observe({ buffered: true, durationThreshold: 16, type: "event" });
}

/** In the page: frames per second for `ms`, scrolling down if asked. */
function countFrames({ ms, scroll }) {
	return new Promise((resolve) => {
		const start = performance.now();
		let frames = 0;
		const step = (now) => {
			if (now - start >= ms) {
				resolve((frames * 1000) / (now - start));
				return;
			}
			frames += 1;
			if (scroll) {
				window.scrollBy({ behavior: "instant", top: 12 });
			}
			requestAnimationFrame(step);
		};
		requestAnimationFrame(step);
	});
}

/** A fresh browser session on the slow `device`, as `use` needs it. */
async function onDevice(browser, device, mode, use) {
	const line = await slowLine(device);
	let context;
	try {
		context = await browser.newContext({
			colorScheme: "dark",
			deviceScaleFactor: device.phone ? 2 : 1,
			hasTouch: device.phone,
			isMobile: device.phone,
			proxy: { server: line.server },
			viewport: { height: device.height, width: device.width },
		});
		await context.addCookies([
			{
				name: "titan-look",
				url: SITE,
				value: `accent%3Dtitan%26lite%3D${mode}`,
			},
		]);
		const page = await context.newPage();
		await page.addInitScript(recordFrames);
		if (mode === "auto") {
			// The site leaves a browser driven by a program out of "Auto".
			await page.addInitScript(() => {
				Object.defineProperty(navigator, "webdriver", { get: () => false });
			});
		}
		const cdp = await context.newCDPSession(page);
		await cdp.send("Network.enable");
		if (without.length > 0) {
			await cdp.send("Network.setBlockedURLs", { urls: without });
		}
		await cdp.send("Emulation.setCPUThrottlingRate", { rate: device.cpu });
		return await use(page, cdp);
	} finally {
		await context?.close();
		line.close();
	}
}

/**
 * The load of a page and the seconds after it: still, then scrolled. The
 * largest paint is read before the scroll: the browser goes on looking while a
 * script scrolls, and would take a picture far down the page for it.
 */
async function visit(page, path) {
	await page.goto(addressOf(path), { timeout: 120_000, waitUntil: "load" });
	const age = await page.evaluate(() => performance.now());
	await page.waitForTimeout(Math.max(4000, STARTED_MS - age));
	const still = await page.evaluate(countFrames, {
		ms: WATCH_MS,
		scroll: false,
	});
	const frames = await page.evaluate(framesUntilNow);
	const paints = await page.evaluate(() => window.__speed?.paints ?? []);
	const largest =
		paints.findLast(({ spoken }) => !spoken) ?? paints.at(-1) ?? NO_PAINT;
	const scrolled = await page.evaluate(countFrames, {
		ms: WATCH_MS,
		scroll: true,
	});
	return {
		frames,
		lcp: largest.at,
		paints,
		scrolled,
		still,
		what: largest.what,
	};
}

/**
 * From the top of the page: a first Tab far down jumps back up to the first
 * link, and the time would be that of drawing the whole top again.
 */
async function pressKeys(page) {
	await page.evaluate(() => window.scrollTo({ behavior: "instant", top: 0 }));
	await page.waitForTimeout(1500);
	await page.evaluate(() => {
		if (window.__speed) {
			window.__speed.pressAt = performance.now();
		}
	});
	for (let press = 0; press < PRESSES; press += 1) {
		await page.keyboard.press("Tab");
		await page.waitForTimeout(500);
	}
}

/** In the page, before its own code: CSS rules after all of the page's own. */
function addRules(css) {
	const sheet = new CSSStyleSheet();
	sheet.replaceSync(css);
	document.adoptedStyleSheets.push(sheet);
}

const load = (browser, device, path, mode, extra) =>
	onDevice(browser, device, mode, async (page, cdp) => {
		await page.addInitScript(recordPaints);
		if (extra) {
			await page.addInitScript(addRules, extra);
		}
		let bytes = 0;
		let requests = 0;
		cdp.on("Network.loadingFinished", (event) => {
			bytes += event.encodedDataLength;
			requests += 1;
		});
		const {
			frames,
			lcp,
			paints: steps,
			scrolled,
			still,
			what,
		} = await visit(page, path);
		await pressKeys(page);
		const paints = await page.evaluate(() => ({
			...window.__speed,
			loaded: performance.getEntriesByType("navigation")[0]?.loadEventEnd ?? 0,
		}));
		await cdp.send("HeapProfiler.enable");
		await cdp.send("HeapProfiler.collectGarbage");
		const { usedSize } = await cdp.send("Runtime.getHeapUsage");
		return {
			blocked: paints.blocked,
			frames,
			heap: usedSize / 1_048_576,
			jumps: await page.evaluate(jumpsUntilNow),
			lcp,
			loaded: paints.loaded,
			press: paints.press,
			pressShift: paints.pressShift,
			requests,
			scrolled,
			shift: paints.shift,
			size: bytes / 1_048_576,
			smooth: smoothFrom(frames.counts),
			steps,
			still,
			what,
		};
	});

/** What kept the page busy, as Markdown lines. */
const why = async (browser, device, path, mode) => {
	const watched = await onDevice(browser, device, mode, (page, cdp) =>
		watchLoad({
			browser,
			cdp,
			page,
			title: `${device.name}, ${path}, low performance mode ${mode}`,
			visit: async () => {
				await visit(page, path);
				await pressKeys(page);
			},
		})
	);
	const styles = await onDevice(browser, device, mode, (page) =>
		watchStyles({ browser, page, visit: () => visit(page, path) })
	);
	return [...watched, ...styles];
};

const COLUMNS = [
	["Largest paint", "lcp", (v) => `${(v / 1000).toFixed(1)} s`],
	["Loaded", "loaded", (v) => `${(v / 1000).toFixed(1)} s`],
	["Page blocked", "blocked", (v) => `${(v / 1000).toFixed(1)} s`],
	["Layout shift", "shift", (v) => v.toFixed(3)],
	["Shift after keys", "pressShift", (v) => v.toFixed(3)],
	["Key press", "press", (v) => (v > 0 ? `${v.toFixed(0)} ms` : "< 16 ms")],
	[
		"Smooth from",
		"smooth",
		(v) => (Number.isFinite(v) ? `${(v / 1000).toFixed(0)} s` : "never"),
	],
	["Frames, still", "still", (v) => `${v.toFixed(0)} fps`],
	["Frames, scrolling", "scrolled", (v) => `${v.toFixed(0)} fps`],
	["Memory (JS)", "heap", (v) => `${v.toFixed(0)} MB`],
	["Downloaded", "size", (v) => `${v.toFixed(1)} MB`],
	["Requests", "requests", (v) => v.toFixed(0)],
];
const median = (values) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
/** Every load's largest paint and what it was: "1.8 s h1, 1.9 s img hero". */
const paintsOf = (results) =>
	results
		.map(({ lcp, what }) => `${(lcp / 1000).toFixed(1)} s ${what}`)
		.join(", ")
		.replaceAll("|", "\\|");
/** For the log: how one load got to its largest paint, step by step. */
const stepsOf = ({ steps }) =>
	steps
		.map(
			({ at, size, spoken, text, what }) =>
				`${(at / 1000).toFixed(1)} s ${what} ${size} px${text && !firstProfile ? ` "${text}"` : ""}${spoken ? " (spoken, left out)" : ""}`
		)
		.join(" > ");

const lines = [
	...(without.length > 0 ? [`Without: \`${without.join(" ")}\``, ""] : []),
	...(style ? ["`+ style`: with the CSS to try.", ""] : []),
	`| Device | Page | Low performance mode | ${COLUMNS.map(([title]) => title).join(" | ")} | Largest paint of each load |`,
	`| --- | --- | --- | ${COLUMNS.map(() => "---").join(" | ")} | --- |`,
];
const reasons = [];
let failed = 0;
const chrome = await chromium.launch({
	args: ["--enable-unsafe-swiftshader"],
});
for (const device of DEVICES) {
	for (const path of pages) {
		for (const mode of modes) {
			const results = extras.map(() => []);
			for (let run = 0; run < runs; run += 1) {
				for (const [index, extra] of extras.entries()) {
					try {
						results[index].push(await load(chrome, device, path, mode, extra));
					} catch (error) {
						console.error(
							withoutPlayers(
								`${device.name} ${path} ${mode}: ${String(error).slice(0, 200)}`
							)
						);
					}
				}
			}
			for (const [index, extra] of extras.entries()) {
				if (results[index].length === 0) {
					failed += 1;
					continue;
				}
				const cells = COLUMNS.map(([, key, show]) =>
					show(median(results[index].map((result) => result[key])))
				);
				const name = extra ? `${mode} + style` : mode;
				const line = `| ${device.name} | \`${path}\` | ${name} | ${cells.join(" | ")} | ${paintsOf(results[index])} |`;
				console.log(line);
				for (const result of results[index]) {
					console.log(`  ${stepsOf(result)}`);
					console.log(`  Frames each second: ${framesLine(result.frames)}`);
					for (const jump of result.jumps) {
						console.log(`  Jump at ${jump}`);
					}
				}
				lines.push(line);
			}
			if (process.env.SPEED_WHY === "1") {
				try {
					reasons.push(
						...(await why(chrome, device, path, mode)).map(withoutPlayers)
					);
				} catch (error) {
					failed += 1;
					console.error(
						withoutPlayers(
							`why ${device.name} ${path}: ${String(error).slice(0, 200)}`
						)
					);
				}
			}
		}
	}
}
await chrome.close();
const machine = `Machine: ${cpus()[0]?.model ?? "unknown"}, ${cpus().length} threads. Compare frame rates only with runs on the same one.`;
console.log(machine);
lines.push("", machine, "", ...reasons);
if (reasons.length > 0) {
	console.log(reasons.join("\n"));
}
if (process.env.GITHUB_STEP_SUMMARY) {
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
if (failed > 0) {
	console.error(`${failed} parts gave no numbers`);
	process.exit(1);
}
