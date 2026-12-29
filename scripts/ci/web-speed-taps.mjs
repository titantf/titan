// How long a tap takes to show the next page of live titan.tf on a slow phone
// (the Web speed workflow with `taps`, #4584): 6x slower processor, slow 4G,
// signed out. The browser stays in the site, as a player does: a page is
// opened and left alone until its own files are in, then the next one is
// opened from it, by a tap on a link of the page or as the menu's link does.
// `SPEED_RUNS` fresh sessions per page, the table has the median. No player or
// topic is named in it. `SPEED_WHY=1` adds, per page, when its answer and its
// scripts were in, how long the processor was busy, what was downloaded, which
// files were in last before the content and, from one more tap, which functions
// of the built files took the most time.
// `SPEED_MODES` and `SPEED_WITHOUT` are those of web-speed.mjs: with "auto" the
// site itself leaves the 3D out on a weak phone, as on a player's first visit.
// "on" is without 3D, "off" is with all of it.
import { appendFileSync } from "node:fs";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script in the Playwright image; the repo never does
import { chromium } from "playwright-core";

import { hearTap, tapSeen } from "./web-speed-heard.mjs";
import { slowLine } from "./web-speed-line.mjs";
import { functionTimes } from "./web-speed-why.mjs";

const SITE = "https://titan.tf";
const PHONE = { cpu: 6, down: 200_000, height: 844, latency: 150, width: 390 };
const runs = Number(process.env.SPEED_RUNS || 3);
const wordsOf = (text) => (text ?? "").split(" ").filter(Boolean);
const modes = wordsOf(process.env.SPEED_MODES || "auto");
const without = wordsOf(process.env.SPEED_WITHOUT);
/** The page before the tap keeps loading things ahead for about this long. */
const SETTLE_MS = 8000;
const LONGEST_MS = 45_000;

/** `link`: the first of these on the page before is tapped. */
const TAPS = [
	{ from: "/market", name: "Home", to: "/" },
	{ from: "/", name: "Market", to: "/market" },
	{ from: "/", name: "Inventory", to: "/inventory" },
	{ from: "/", name: "Shop", to: "/shop" },
	{ from: "/", name: "Contracts", to: "/contracts" },
	{ from: "/", name: "Petdex", to: "/pets" },
	{
		from: "/leaderboards",
		// A player's name: not a row that holds its place while the board loads,
		// and not the picture that goes when the figure in 3D is there.
		link: 'main a[href^="/u/"]:not([href^="/u/sample-"], [aria-hidden])',
		name: "A profile",
	},
	{
		from: "/forum",
		link: 'main a[href^="/forum/thread/"]',
		name: "A forum topic",
	},
];

/**
 * In the page: looks at every frame after the tap. `sign`: the first one with
 * anything new to see (the progress bar, or the next page or its grey boxes).
 * `opened`: the next page is there, maybe as grey boxes. `ready`: the first
 * screen has no grey boxes, and none came back for a second.
 */
function watchTap({ longest, to }) {
	const start = performance.now();
	const before = window.location.pathname;
	const seen = { busy: 0, opened: 0, ready: 0, sign: 0 };
	new PerformanceObserver((list) => {
		for (const { duration } of list.getEntries()) {
			seen.busy += seen.ready === 0 ? duration : 0;
		}
	}).observe({ type: "longtask" });
	const since = () => Math.round(performance.now() - start);
	const hasBones = () =>
		[
			...document.querySelectorAll(
				'main :is([data-slot="skeleton"], [skullet-rect])'
			),
		].some((bone) => {
			const { bottom, top, width } = bone.getBoundingClientRect();
			return width > 0 && bottom > 0 && top < window.innerHeight;
		});
	return new Promise((resolve) => {
		const look = () => {
			const hasBar = document.documentElement.hasAttribute("data-navigating");
			if (window.location.pathname !== before && seen.opened === 0) {
				seen.opened = since();
			}
			if (seen.sign === 0 && (hasBar || seen.opened > 0)) {
				seen.sign = since();
			}
			if (seen.opened > 0) {
				if (hasBones()) {
					seen.ready = 0;
				} else if (seen.ready === 0) {
					seen.ready = since();
				}
			}
			const isDone = seen.ready > 0 && since() - seen.ready > 1000;
			if (isDone || since() > longest) {
				resolve(seen);
				return;
			}
			requestAnimationFrame(look);
		};
		if (to) {
			window.next.router.push(to);
		}
		look();
	});
}

/** Counts everything the browser asks for from now on. */
function countLoads(cdp) {
	const asked = new Map();
	const loads = { answer: 0, bytes: 0, files: [], requests: 0 };
	cdp.on(
		"Network.requestWillBeSent",
		({ request, requestId, timestamp, type }) => {
			asked.set(requestId, { at: timestamp, type, url: request.url });
		}
	);
	cdp.on("Network.responseReceived", ({ requestId, timestamp }) => {
		const { at, url } = asked.get(requestId) ?? {};
		if (at && url.includes("_rsc=")) {
			loads.answer = Math.max(loads.answer, (timestamp - at) * 1000);
		}
	});
	cdp.on(
		"Network.loadingFinished",
		({ encodedDataLength, requestId, timestamp }) => {
			const file = asked.get(requestId);
			if (file) {
				loads.bytes += encodedDataLength;
				loads.requests += 1;
				loads.files.push({ ...file, bytes: encodedDataLength, end: timestamp });
			}
		}
	);
	return loads;
}

/** Runs `work`; with `isWatched` it also answers with the profiler's look. */
async function watched(cdp, isWatched, work) {
	if (!isWatched) {
		return await work();
	}
	await cdp.send("Profiler.enable");
	await cdp.send("Profiler.start");
	const seen = await work();
	const { profile } = await cdp.send("Profiler.stop");
	return { ...seen, profile };
}

async function tap(browser, { from, link, to }, mode, isWatched = false) {
	const line = await slowLine(PHONE);
	let context;
	try {
		context = await browser.newContext({
			colorScheme: "dark",
			deviceScaleFactor: 2,
			hasTouch: true,
			isMobile: true,
			proxy: { server: line.server },
			viewport: { height: PHONE.height, width: PHONE.width },
		});
		await context.addCookies([
			{
				name: "titan-look",
				url: SITE,
				value: `accent%3Dtitan%26lite%3D${mode}`,
			},
		]);
		const page = await context.newPage();
		await page.addInitScript(`window.__watchTap = ${watchTap}`);
		if (link) {
			await page.addInitScript(hearTap, { link, longest: LONGEST_MS });
		}
		const cdp = await context.newCDPSession(page);
		await cdp.send("Network.enable");
		if (without.length > 0) {
			await cdp.send("Network.setBlockedURLs", { urls: without });
		}
		await cdp.send("Emulation.setCPUThrottlingRate", { rate: PHONE.cpu });
		await page.goto(`${SITE}${from}`, { timeout: 120_000, waitUntil: "load" });
		await page.waitForTimeout(SETTLE_MS);
		const loads = countLoads(cdp);
		if (!link) {
			const seen = await watched(cdp, isWatched, () =>
				page.evaluate((options) => window.__watchTap(options), {
					longest: LONGEST_MS,
					to,
				})
			);
			return { ...seen, ...loads };
		}
		const target = page.locator(link).filter({ visible: true }).first();
		await target.scrollIntoViewIfNeeded();
		const seen = await watched(cdp, isWatched, async () => {
			await target.tap();
			// The clock starts in the page, with the finger's own click.
			return await tapSeen(page, nameOf, 90_000);
		});
		return { ...seen, ...loads };
	} finally {
		await context?.close();
		line.close();
	}
}

const seconds = (value) =>
	value > 0 ? `${(value / 1000).toFixed(2)} s` : "never";
const COLUMNS = [
	["First sign", "sign", seconds],
	["Next page opens", "opened", seconds],
	["Content", "ready", seconds],
	["Slowest page answer", "answer", seconds],
	["Downloaded", "bytes", (value) => `${Math.round(value / 1024)} KB`],
	["Requests", "requests", String],
];
const median = (values) =>
	[...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const kilobytes = (value) => `${Math.round(value / 1024)} KB`;
const PAGE_ID = /\/(u|thread)\/[^/]+/;
const LONG_NUMBER = /\d{6,}/g;
/** The path alone, without the ids of players and topics. */
const nameOf = (url) => {
	const { hostname, pathname } = new URL(url);
	const path = pathname.replace(PAGE_ID, "/$1/...").replace(LONG_NUMBER, "...");
	return `${hostname === "titan.tf" ? "" : hostname}${path}`.slice(-90);
};

/** What the tap waited for: one line of times, the kinds and the big files. */
function whyOf({ busy, files, ready }) {
	const start = Math.min(...files.map(({ at }) => at));
	const lastOf = (list) =>
		seconds(Math.max(0, ...list.map(({ end }) => (end - start) * 1000)));
	const isAnswer = ({ url }) => url.includes("_rsc=");
	const kinds = new Map();
	for (const file of files) {
		const key = isAnswer(file) ? "Answer" : file.type;
		const kind = kinds.get(key) ?? { bytes: 0, count: 0 };
		kinds.set(key, { bytes: kind.bytes + file.bytes, count: kind.count + 1 });
	}
	const big = [...files].sort((a, b) => b.bytes - a.bytes).slice(0, 12);
	const last = files
		.filter(({ end }) => (end - start) * 1000 <= ready)
		.sort((a, b) => b.end - a.end)
		.slice(0, 12);
	const lineOf = ({ at, bytes, end, url }) =>
		`  ${kilobytes(bytes)} ${nameOf(url)} ${(at - start).toFixed(2)} to ${(end - start).toFixed(2)} s`;
	return [
		`content ${seconds(ready)}, answers in ${lastOf(files.filter(isAnswer))}, scripts in ${lastOf(files.filter(({ type }) => type === "Script"))}, processor busy ${seconds(busy)}`,
		[...kinds]
			.map(
				([kind, { bytes, count }]) => `${kind} ${count} (${kilobytes(bytes)})`
			)
			.join(", "),
		...big.map(lineOf),
		"in last before the content:",
		...last.map(lineOf),
	];
}

/** The functions that took the most time in one more tap. */
async function functionsOf(step, mode) {
	try {
		const { profile, ready } = await tap(chrome, step, mode, true);
		const times = [...functionTimes(profile)].sort((a, b) => b[1] - a[1]);
		return [
			`most time in functions, content ${seconds(ready)}:`,
			...times
				.slice(0, 20)
				.map(([name, ms]) => `  ${ms.toFixed(0)} ms ${name}`),
		];
	} catch (error) {
		return [`no functions: ${String(error).slice(0, 200)}`];
	}
}

const lines = [
	...(without.length > 0 ? [`Without: \`${without.join(" ")}\``, ""] : []),
	`| Tap to | Low performance mode | ${COLUMNS.map(([title]) => title).join(" | ")} | Content of each tap |`,
	`| --- | --- | ${COLUMNS.map(() => "---").join(" | ")} | --- |`,
];
let failed = 0;
const chrome = await chromium.launch({
	args: ["--enable-unsafe-swiftshader"],
});
const steps = TAPS.flatMap((page) =>
	modes.map((lite) => ({ mode: lite, step: page }))
);
for (const { mode, step } of steps) {
	const results = [];
	for (let run = 0; run < runs; run += 1) {
		try {
			results.push(await tap(chrome, step, mode));
		} catch (error) {
			console.error(`${step.name}: ${String(error).slice(0, 200)}`);
		}
	}
	if (results.length === 0) {
		failed += 1;
		continue;
	}
	const cells = COLUMNS.map(([, key, show]) =>
		show(median(results.map((result) => result[key])))
	);
	const each = [
		...results.map(({ ready }) => seconds(ready)),
		...new Array(runs - results.length).fill("no number"),
	].join(", ");
	const line = `| ${step.name} | ${mode} | ${cells.join(" | ")} | ${each} |`;
	console.log(line);
	lines.push(line);
	if (process.env.SPEED_WHY === "1") {
		const middle = median(results.map(({ ready }) => ready));
		const why = whyOf(results.find(({ ready }) => ready === middle));
		why.push(...(await functionsOf(step, mode)));
		console.log(why.join("\n"));
	}
}
await chrome.close();
if (process.env.GITHUB_STEP_SUMMARY) {
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}
if (failed > 0) {
	console.error(`${failed} pages gave no numbers`);
	process.exit(1);
}
