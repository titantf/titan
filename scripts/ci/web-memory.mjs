// How much memory and processor time a tab with live titan.tf takes, signed
// out (the Web memory workflow, .github/workflows/web-memory.yml, #1819). Runs
// in the Playwright image, no repo install.
//
// `MEMORY_PLAN`:
//   pages    each of `MEMORY_PAGES` in a tab of its own
//   changes  one tab that goes through `MEMORY_PAGES` inside the site,
//            `MEMORY_CHANGES` times, and back to the first page
//   idle     one tab on the first page for `MEMORY_MINUTES`, nobody touching it
//   hidden   each of `MEMORY_PAGES` in front, then behind another tab
// `{top}` in a path is the first player of /leaderboards. `MEMORY_LITE`: the
// low performance mode, "on" or "off". Prints Markdown tables and writes them
// to `GITHUB_STEP_SUMMARY`. `MEMORY_MAX_GROWTH_MB`: fail when the memory after
// the page changes is more than this over the first time on that page.
// `MEMORY_DRAWING`: "card" draws pages as a computer with a graphics card does
// (here the card is software too), "plain" without one. They keep drawn
// pictures in very different ways, so the tab's size differs a lot.
import { appendFileSync, readFileSync } from "node:fs";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script in the Playwright image; the repo never does
import { chromium } from "playwright-core";

import { heldElements, takeSnapshot } from "./web-memory-held.mjs";
import { countWork, lookAtPage } from "./web-memory-page.mjs";

const SITE = process.env.MEMORY_SITE || "https://titan.tf";
const PAGE = /^\/[\w\-/?=&.%{}]*$/;
const PRIVATE = /^Private_(?:Clean|Dirty):\s+(\d+) kB/gm;
const STEAM_ID = /\d{17}/;
const GIT_BASH_ROOT = /(?<!\S)[A-Z]:\/(?:Program Files\/)?Git\//g;
const GIT_BASH_DRIVE = /(?<!\S)([A-Z]):\//g;
const MB = 1_048_576;
const SETTLE_MS = 8000;
const WATCH_MS = 10_000;

/**
 * Git Bash on Windows rewrites a path before `gh` sends it: `/shop` arrives as
 * `C:/Program Files/Git/shop` and `/u/1` as `U:/1`. This gives the path back.
 */
const sitePaths = (text) =>
	text
		.replace(GIT_BASH_ROOT, "/")
		.replace(GIT_BASH_DRIVE, (_, letter) => `/${letter.toLowerCase()}/`);

const plan = process.env.MEMORY_PLAN || "pages";
const lite = process.env.MEMORY_LITE === "on" ? "on" : "off";
const changes = Number(process.env.MEMORY_CHANGES || 20);
const drawing = process.env.MEMORY_DRAWING === "plain" ? "plain" : "card";
const minutes = Number(process.env.MEMORY_MINUTES || 30);
const maxGrowth = Number(process.env.MEMORY_MAX_GROWTH_MB || 0);
let pages = sitePaths(process.env.MEMORY_PAGES ?? "")
	.split(/\s+/)
	.filter(Boolean);
if (pages.length === 0 || !pages.every((path) => PAGE.test(path))) {
	console.error("MEMORY_PAGES must be paths on titan.tf, such as / /shop");
	process.exit(64);
}

const say = (line) => {
	console.log(line);
	if (process.env.GITHUB_STEP_SUMMARY) {
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
	}
};
const mb = (bytes) => `${Math.round(bytes / MB)} MB`;

// Only the whole Chromium hides a tab behind another one, and only without the
// switches that keep hidden pages awake for tests.
const browser = await chromium.launch({
	args: [
		"--enable-unsafe-swiftshader",
		"--js-flags=--expose-gc",
		...(drawing === "card"
			? [
					"--enable-gpu-rasterization",
					"--ignore-gpu-blocklist",
					"--use-angle=swiftshader",
					"--use-gl=angle",
				]
			: []),
	],
	...(plan === "hidden" && {
		channel: "chromium",
		ignoreDefaultArgs: [
			"--disable-background-timer-throttling",
			"--disable-backgrounding-occluded-windows",
			"--disable-renderer-backgrounding",
		],
	}),
});
const whole = await browser.newBrowserCDPSession();

/** Memory only this process has, from the system itself. */
function privateBytes(pid) {
	try {
		const rollup = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
		return [...rollup.matchAll(PRIVATE)].reduce(
			(sum, [, kb]) => sum + Number(kb) * 1024,
			0
		);
	} catch {
		return 0;
	}
}

/** Memory and processor time of the tabs, and of the drawing process. */
async function processes() {
	const { processInfo } = await whole.send("SystemInfo.getProcessInfo");
	const total = { gpu: 0, gpuCpu: 0, tab: 0, tabCpu: 0 };
	for (const { cpuTime, id, type } of processInfo) {
		if (type === "renderer") {
			total.tab += privateBytes(id);
			total.tabCpu += cpuTime;
		} else if (type === "GPU") {
			total.gpu += privateBytes(id);
			total.gpuCpu += cpuTime;
		}
	}
	return total;
}

const sizeOf = (nodes, name) => {
	const own = nodes[name]?.attrs?.size?.value;
	if (own) {
		return Number.parseInt(own, 16);
	}
	const depth = name.split("/").length + 1;
	return Object.keys(nodes)
		.filter(
			(one) => one.startsWith(`${name}/`) && one.split("/").length === depth
		)
		.reduce((sum, one) => sum + sizeOf(nodes, one), 0);
};

/** Chrome's own account of what the memory is for, largest first. */
async function parts() {
	const events = [];
	const collect = ({ value }) => events.push(...value);
	whole.on("Tracing.dataCollected", collect);
	await whole.send("Tracing.start", {
		traceConfig: {
			includedCategories: ["disabled-by-default-memory-infra"],
			memoryDumpConfig: { triggers: [] },
		},
		transferMode: "ReportEvents",
	});
	await whole.send("Tracing.requestMemoryDump", { levelOfDetail: "detailed" });
	const done = new Promise((resolve) => {
		whole.once("Tracing.tracingComplete", resolve);
	});
	await whole.send("Tracing.end");
	await done;
	whole.off("Tracing.dataCollected", collect);
	const total = new Map();
	for (const event of events) {
		const nodes = event.args?.dumps?.allocators;
		if (event.ph === "v" && nodes) {
			const roots = new Set(Object.keys(nodes).map((one) => one.split("/")[0]));
			for (const root of roots) {
				if (root !== "global") {
					total.set(root, (total.get(root) ?? 0) + sizeOf(nodes, root));
				}
			}
		}
	}
	return [...total]
		.filter(([, size]) => size > 2 * MB)
		.sort((a, b) => b[1] - a[1])
		.map(([name, size]) => `${name} ${mb(size)}`)
		.join(", ");
}

async function openTab() {
	const context = await browser.newContext({
		colorScheme: "dark",
		viewport: { height: 900, width: 1440 },
	});
	await context.addCookies([
		{
			name: "titan-look",
			url: SITE,
			value: `accent%3Dtitan%26lite%3D${lite}`,
		},
	]);
	await context.addInitScript(countWork);
	const page = await context.newPage();
	const cdp = await context.newCDPSession(page);
	await cdp.send("Performance.enable");
	return { cdp, context, page };
}

const go = async (page, path) => {
	await page.goto(`${SITE}${path}`, {
		timeout: 90_000,
		waitUntil: "domcontentloaded",
	});
	await page.waitForTimeout(SETTLE_MS);
};

/** The tab as it is now, after the browser threw away what nobody holds. */
async function measure({ cdp, page }, { cpu = true } = {}) {
	const before = await processes();
	const framesBefore = await page.evaluate(() => window.__work.frames);
	const first = await metricsOf(cdp);
	if (cpu) {
		await page.waitForTimeout(WATCH_MS);
	}
	const after = await processes();
	const last = await metricsOf(cdp);
	const frames = await page.evaluate(() => window.__work.frames);
	await cdp.send("HeapProfiler.enable");
	await cdp.send("HeapProfiler.collectGarbage");
	await cdp.send("HeapProfiler.collectGarbage");
	await cdp.send("HeapProfiler.disable");
	const clean = await metricsOf(cdp);
	const now = await processes();
	const share = (key) => ((after[key] - before[key]) * 1000 * 100) / WATCH_MS;
	return {
		documents: clean.Documents,
		frames: ((frames - framesBefore) * 1000) / WATCH_MS,
		gpu: now.gpu,
		gpuCpu: share("gpuCpu"),
		heap: clean.JSHeapUsedSize,
		layouts: ((last.LayoutCount - first.LayoutCount) * 1000) / WATCH_MS,
		listeners: clean.JSEventListeners,
		nodes: clean.Nodes,
		styles:
			((last.RecalcStyleCount - first.RecalcStyleCount) * 1000) / WATCH_MS,
		tab: now.tab,
		tabCpu: share("tabCpu"),
		...(await page.evaluate(lookAtPage)),
	};
}

async function metricsOf(cdp) {
	const { metrics } = await cdp.send("Performance.getMetrics");
	return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
}

const COLUMNS = [
	["Tab", (m) => mb(m.tab)],
	["Drawing", (m) => mb(m.gpu)],
	["Scripts", (m) => mb(m.heap)],
	["Nodes", (m) => `${m.nodes}`],
	["Listeners", (m) => `${m.listeners}`],
	["Pictures", (m) => `${m.pictures}, ${Math.round(m.pictureMb)} MB`],
	["Canvases", (m) => `${m.canvases}, ${Math.round(m.canvasMb)} MB`],
	["WebGL", (m) => `${m.contexts}`],
	["Animations (off screen)", (m) => `${m.animations} (${m.unseen})`],
	["Frames asked/s", (m) => m.frames.toFixed(0)],
	["Styles/s", (m) => m.styles.toFixed(0)],
	["Layouts/s", (m) => m.layouts.toFixed(0)],
	["Tab processor", (m) => `${m.tabCpu.toFixed(0)}%`],
	["Drawing processor", (m) => `${m.gpuCpu.toFixed(0)}%`],
];
const startTable = (first) => {
	say(`\n| ${first} | ${COLUMNS.map(([title]) => title).join(" | ")} |`);
	say(`| --- | ${COLUMNS.map(() => "---").join(" | ")} |`);
};
const row = (name, m) =>
	say(`| ${name} | ${COLUMNS.map(([, show]) => show(m)).join(" | ")} |`);
const notes = [];
const note = (name, m, by) => {
	notes.push(
		`- **${name}** ${by ? `memory: ${by}. ` : ""}animations: ${JSON.stringify(m.animationsBy)}; long lists: ${JSON.stringify(m.longLists)}; pictures larger than shown: ${JSON.stringify(m.tooLarge)}; videos: ${m.videos}; low performance: ${m.lite}`
	);
};

if (pages.some((path) => path.includes("{top}"))) {
	const tab = await openTab();
	await go(tab.page, "/leaderboards/career");
	const href = await tab.page
		.locator('main a[href^="/u/"]')
		.first()
		.getAttribute("href", { timeout: 20_000 });
	const [, , top] = href.split("/");
	pages = pages.map((path) => path.replace("{top}", top));
	await tab.context.close();
}
const shown = (path) => `\`${path.replace(STEAM_ID, "{top}")}\``;

let failed = 0;
say(
	`\n### ${plan}, low performance mode ${lite}, drawing ${drawing}, signed out, 1440x900`
);
const { gpu } = await whole.send("SystemInfo.getInfo");
say(`Drawn by: ${JSON.stringify(gpu.featureStatus ?? {})}`);
if (plan === "pages") {
	startTable("Page");
	for (const path of pages) {
		const tab = await openTab();
		try {
			await go(tab.page, path);
			const m = await measure(tab);
			row(shown(path), m);
			note(shown(path), m, await parts());
		} catch (error) {
			failed += 1;
			console.error(`${path}: ${String(error).slice(0, 300)}`);
		}
		await tab.context.close();
	}
}

/** A page change as a link makes it: the site stays, only the page is new. */
async function change(page, path) {
	await page.evaluate((to) => window.next.router.push(to), path);
	await page.waitForURL((url) => url.pathname === path.split("?")[0], {
		timeout: 45_000,
	});
	await page.waitForTimeout(4000);
	// Down the page and up again, so what loads on sight has loaded.
	await page.mouse.wheel(0, 2500);
	await page.waitForTimeout(700);
	await page.mouse.wheel(0, -2500);
	await page.waitForTimeout(700);
}

if (plan === "changes") {
	const tab = await openTab();
	const [home, ...others] = pages;
	await go(tab.page, home);
	startTable("Page changes");
	// The first round loads what stays for good (code, fonts, shared stages).
	const seen = [await measure(tab)];
	row("0", seen[0]);
	const round = async (from, count) => {
		for (let step = 0; step < count - 1; step += 1) {
			const path = others[(from + step) % others.length];
			try {
				await change(tab.page, path);
			} catch (error) {
				failed += 1;
				console.error(`${path}: ${String(error).slice(0, 300)}`);
			}
		}
		await change(tab.page, home);
		await tab.page.waitForTimeout(SETTLE_MS);
	};
	for (let done = 0; done < changes; done += others.length + 1) {
		await round(0, others.length + 1);
		const m = await measure(tab);
		seen.push(m);
		row(`${done + others.length + 1}, back on ${shown(home)}`, m);
	}
	note("after the changes", seen.at(-1), await parts());
	// What Chrome keeps only while there is room, and drops when a computer
	// runs low: the rest is what the site holds.
	await whole.send("Memory.simulatePressureNotification", {
		level: "critical",
	});
	await tab.page.waitForTimeout(SETTLE_MS);
	const low = await measure(tab);
	row("the same, once the computer runs low on memory", low);
	note("once the computer runs low", low, await parts());
	const grown = (seen.at(-1).heap - seen[1].heap) / MB;
	say(
		`\nScripts after round 1 to the last round: ${grown.toFixed(1)} MB; nodes ${seen.at(-1).nodes - seen[1].nodes}; listeners ${seen.at(-1).listeners - seen[1].listeners}.`
	);
	const held = heldElements(await takeSnapshot(tab.cdp));
	say(`\nParts of pages that are gone, still held: ${held.total}`);
	for (const { names, size, way } of held.groups) {
		say(`- ${size} (${names.join(", ")}): \`${way.replaceAll("`", "'")}\``);
	}
	if (maxGrowth > 0 && grown > maxGrowth) {
		failed += 1;
		console.error(`grew ${grown.toFixed(1)} MB, more than ${maxGrowth} MB`);
	}
}

if (plan === "idle") {
	const tab = await openTab();
	await go(tab.page, pages[0]);
	startTable(`Minutes on ${shown(pages[0])}`);
	const start = Date.now();
	const every = Math.max(1, minutes / 6);
	for (let at = 0; at <= minutes; at += every) {
		await tab.page.waitForTimeout(
			Math.max(0, start + at * 60_000 - Date.now())
		);
		const m = await measure(tab);
		row(`${Math.round(at)}`, m);
		if (at === 0 || at + every > minutes) {
			note(`minute ${Math.round(at)}`, m, await parts());
		}
	}
}

if (plan === "hidden") {
	startTable("Page");
	for (const path of pages) {
		const tab = await openTab();
		try {
			await go(tab.page, path);
			row(`${shown(path)}, in front`, await measure(tab));
			// Another tab in front: the page must rest.
			await tab.cdp.send("Emulation.setFocusEmulationEnabled", {
				enabled: false,
			});
			const front = await tab.context.newPage();
			await front.bringToFront();
			await tab.page.waitForTimeout(SETTLE_MS);
			const m = await measure(tab);
			row(`${shown(path)}, behind another tab`, m);
			if (!m.hidden) {
				throw new Error("the browser did not hide the tab");
			}
		} catch (error) {
			failed += 1;
			console.error(`${path}: ${String(error).slice(0, 300)}`);
		}
		await tab.context.close();
	}
}

say(`\n${notes.join("\n")}`);
await browser.close();
if (failed > 0) {
	console.error(`${failed} steps failed`);
	process.exit(1);
}
