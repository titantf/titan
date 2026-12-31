/**
 * Plays today's climb tower in Chromium and records every frame's time, to
 * measure the map switches and to shoot the climber at chosen floors.
 *
 *   bun scripts/climb/frame-times.ts --url http://localhost:3001/arcade/climb \
 *     --width 1440 --height 900 --floors 120 --out climb-1440.json \
 *     [--throttle 4] [--shot 108:before-108.png] [--stand 3] \
 *     [--profile climb.cpuprofile] [--assets D:/tf-assets | --asset-origin URL]
 *     [--swiftshader] [--ready]
 *
 * --throttle slows the CPU the way Chrome's DevTools does (a throttled
 * desktop profile, not a real phone). --shot takes a picture once the
 * climber stands on that floor; --stand keeps him there that many seconds
 * before the run goes on. --profile writes a CPU profile of the run and
 * prints what ran in its longest busy stretches. --assets answers the
 * page's /assets/tf/* requests from that folder (the asset tool's output),
 * for a dev server started without ASSETS_DIR; --asset-origin answers them
 * from another site that serves them (fetched once each). The page runs
 * with the machine's GPU, or with SwiftShader (software WebGL, for a
 * machine with no GPU: compare runs with each other, not with a GPU). There
 * a map takes longer to get ready than 50 floors take to climb: --ready
 * stops the game's clock before each switch until the next map stands
 * ready, as it does for a player.
 *
 * The result has, for each map switch the run climbs past, the longest
 * frame round it (from a few floors before the switch to the floors after
 * it, where the map after it is stood up hidden), the time the long frames
 * there blocked the page, and those frames with the scripts that ran. `sent`
 * is the most one frame there sent to the GPU: kilobytes of vertices, meshes
 * drawn for the first time, and textures. Unlike the times, these are the
 * same on every machine. A profile's busy stretches say the floor they were
 * on.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
	dailyNumber,
	dailySeed,
	makeCourse,
	ZONES,
} from "@hype/contracts/climb-engine";
import { chromium } from "@playwright/test";

import { busyStretches, type CpuProfile } from "./busy-stretches";

const { values } = parseArgs({
	options: {
		"asset-origin": { type: "string" },
		assets: { type: "string" },
		floors: { default: "120", type: "string" },
		gap: { default: "190", type: "string" },
		height: { default: "900", type: "string" },
		out: { type: "string" },
		profile: { type: "string" },
		ready: { default: false, type: "boolean" },
		shot: { multiple: true, type: "string" },
		stand: { default: "2", type: "string" },
		swiftshader: { default: false, type: "boolean" },
		throttle: { default: "1", type: "string" },
		url: { default: "http://localhost:3001/arcade/climb", type: "string" },
		width: { default: "1440", type: "string" },
	},
});

/** Floors before and after a map switch its frames are summed up over:
 * after it, the next map is loaded and sent to the GPU behind this one. */
const SWITCH_BEFORE = 3;
const SWITCH_AFTER = 45;
/** With --ready: a map counts as ready once this many textures of it were
 * made and then nothing for this long, and is not waited for longer than this. */
const READY_AFTER = 5;
const READY_QUIET_MS = 5000;
const READY_LIMIT_MS = 120_000;

const FLOOR_SHOWN = /FLOOR\s+(\d+)/i;
const MAP_LOADING = /Loading TF2|Loading the map|Setting up the map/i;
const TRAILING_SLASHES = /\/+$/;

/** A long animation frame the browser saw (PerformanceLongAnimationFrameTiming),
 * with the floor the run was on. */
interface LongFrame {
	blocking: number;
	duration: number;
	floor: number;
	/** From the frame's start to its rendering, in ms (its script and tasks). */
	render: number;
	scripts: {
		duration: number;
		fn: string;
		invoker: string;
		layout: number;
		source: string;
	}[];
	start: number;
}

const floors = Number(values.floors);
const course = makeCourse(dailySeed(dailyNumber()));
const sides: number[] = [];
for (let f = 0; f < floors; f += 1) {
	const here = course.at(f).x;
	sides.push(course.at(f + 1).x > here ? 1 : -1);
}
const shots = new Map<number, string>();
for (const s of values.shot ?? []) {
	const cut = s.indexOf(":");
	if (cut > 0) {
		shots.set(Number(s.slice(0, cut)), s.slice(cut + 1));
	}
}

const width = Number(values.width);
const browser = await chromium.launch({
	args: values.swiftshader
		? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
		: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
	channel: "chromium",
	// The same override the e2e config reads, for a Chromium other than
	// the one this Playwright version expects.
	executablePath: process.env.E2E_CHROMIUM,
});
const page = await browser.newPage({
	deviceScaleFactor: width <= 500 ? 3 : 1,
	hasTouch: width <= 500,
	isMobile: width <= 500,
	viewport: { height: Number(values.height), width },
});
const ASSET_PATH = /\/assets\/tf\/(.+)$/;
const ASSET_TYPES: Record<string, string> = {
	".glb": "model/gltf-binary",
	".json": "application/json",
	".png": "image/png",
	".webp": "image/webp",
};
if (values.assets) {
	const root = resolve(values.assets);
	await page.route(ASSET_PATH, (route) => {
		const { pathname } = new URL(route.request().url());
		const rest = decodeURIComponent(pathname.match(ASSET_PATH)?.[1] ?? "");
		const file = resolve(root, rest);
		const contentType = ASSET_TYPES[extname(file).toLowerCase()];
		if (!(contentType && file.startsWith(`${root}${sep}`))) {
			return route.fulfill({ status: 404 });
		}
		try {
			return route.fulfill({ body: readFileSync(file), contentType });
		} catch {
			return route.fulfill({ status: 404 });
		}
	});
} else if (values["asset-origin"]) {
	const origin = values["asset-origin"].replace(TRAILING_SLASHES, "");
	const fetched = new Map<
		string,
		Promise<{ body: Buffer; contentType: string; status: number }>
	>();
	await page.route(ASSET_PATH, async (route) => {
		const { pathname } = new URL(route.request().url());
		let answer = fetched.get(pathname);
		if (!answer) {
			answer = fetch(`${origin}${pathname}`).then(async (got) => ({
				body: Buffer.from(await got.arrayBuffer()),
				contentType:
					got.headers.get("content-type") ?? "application/octet-stream",
				status: got.status,
			}));
			fetched.set(pathname, answer);
		}
		try {
			return route.fulfill(await answer);
		} catch {
			return route.fulfill({ status: 502 });
		}
	});
}
const cdp = await page.context().newCDPSession(page);
await page.addInitScript(() => {
	const sent = { bytes: 0, meshes: 0, textures: 0 };
	/** Textures made since the page opened, and when the last texture or
	 * first draw was. */
	const made = { at: 0, textures: 0 };
	/** Time the game does not see, and since when its clock stands. */
	const clock = { behind: 0, stopped: 0 };
	const nextFrame = window.requestAnimationFrame.bind(window);
	Object.assign(window, {
		__clock: clock,
		__made: made,
		__nextFrame: nextFrame,
		__sent: sent,
	});
	window.requestAnimationFrame = (draw) =>
		nextFrame((t) => draw((clock.stopped || t) - clock.behind));
	const gl = WebGL2RenderingContext.prototype;
	const { bufferData, createVertexArray, texStorage2D, texSubImage2D } = gl;
	gl.texStorage2D = function (
		this: WebGL2RenderingContext,
		...args: unknown[]
	) {
		made.textures += 1;
		made.at = performance.now();
		return Reflect.apply(texStorage2D, this, args);
	};
	gl.bufferData = function (this: WebGL2RenderingContext, ...args: unknown[]) {
		const [, data] = args;
		sent.bytes +=
			typeof data === "number"
				? data
				: ((data as ArrayBufferView | null)?.byteLength ?? 0);
		return Reflect.apply(bufferData, this, args);
	};
	// three makes one vertex array for each mesh it first draws.
	gl.createVertexArray = function (this: WebGL2RenderingContext) {
		sent.meshes += 1;
		made.at = performance.now();
		return Reflect.apply(createVertexArray, this, []);
	};
	gl.texSubImage2D = function (
		this: WebGL2RenderingContext,
		...args: unknown[]
	) {
		sent.textures += 1;
		return Reflect.apply(texSubImage2D, this, args);
	};
});
await page.goto(values.url, { waitUntil: "domcontentloaded" });
const gpu = await page.evaluate(() => {
	const gl = document.createElement("canvas").getContext("webgl2");
	const info = gl?.getExtension("WEBGL_debug_renderer_info");
	return info && gl
		? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
		: "none";
});
await page.getByRole("button", { name: "Climb today's tower" }).waitFor();
await page.waitForFunction(
	(loading) => !new RegExp(loading, "i").test(document.body.innerText),
	MAP_LOADING.source,
	{ timeout: 240_000 }
);
interface PageClock {
	__clock: { behind: number; stopped: number };
	__made: { at: number; textures: number };
}
const madeSoFar = () =>
	page.evaluate(() => (window as unknown as PageClock).__made.textures);
/** What had reached the GPU when the map on show came up. */
let madeBefore = await madeSoFar();
await page.waitForTimeout(1500);
if (Number(values.throttle) > 1) {
	await cdp.send("Emulation.setCPUThrottlingRate", {
		rate: Number(values.throttle),
	});
}

await page.evaluate(() => {
	const w = window as unknown as {
		__frames: [number, number, number, number, number, number][];
		__floor: number;
		__long: LongFrame[];
		__nextFrame: typeof requestAnimationFrame;
		__sent: { bytes: number; meshes: number; textures: number };
	};
	w.__frames = [];
	w.__floor = 0;
	w.__long = [];
	interface LoafScript {
		duration: number;
		forcedStyleAndLayoutDuration: number;
		invoker: string;
		sourceFunctionName: string;
		sourceURL: string;
	}
	interface Loaf {
		blockingDuration: number;
		duration: number;
		renderStart: number;
		scripts: LoafScript[];
		startTime: number;
	}
	try {
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries() as unknown as Loaf[]) {
				w.__long.push({
					blocking: Math.round(entry.blockingDuration),
					duration: Math.round(entry.duration),
					floor: w.__floor,
					render: Math.round(
						(entry.renderStart || entry.startTime + entry.duration) -
							entry.startTime
					),
					scripts: entry.scripts.map((script) => ({
						duration: Math.round(script.duration),
						fn: script.sourceFunctionName,
						invoker: script.invoker,
						layout: Math.round(script.forcedStyleAndLayoutDuration),
						source: (script.sourceURL.split("/").at(-1) ?? "").slice(0, 60),
					})),
					start: Math.round(entry.startTime),
				});
			}
		}).observe({ type: "long-animation-frame" });
	} catch {
		// A browser without long animation frames: the frame times still count.
	}
	let last = performance.now();
	const tick = (t: number) => {
		w.__frames.push([
			Math.round(t),
			Math.round((t - last) * 10) / 10,
			w.__floor,
			Math.round(w.__sent.bytes / 1024),
			w.__sent.meshes,
			w.__sent.textures,
		]);
		w.__sent.bytes = 0;
		w.__sent.meshes = 0;
		w.__sent.textures = 0;
		last = t;
		w.__nextFrame(tick);
	};
	w.__nextFrame(tick);
});
/** The page's clock when the profile starts, to put its stretches on floors. */
let profileAt = 0;
if (values.profile) {
	profileAt = await page.evaluate(() => performance.now());
	await cdp.send("Profiler.enable");
	await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
	await cdp.send("Profiler.start");
}
await page.getByRole("button", { name: "Climb today's tower" }).click();
await page.waitForTimeout(500);

/** Stops the game's clock until the next map stands ready; frames are still
 * drawn, and counted. */
async function untilReady() {
	await page.evaluate(() => {
		(window as unknown as PageClock).__clock.stopped = performance.now();
	});
	await page
		.waitForFunction(
			([before, after, quiet]) => {
				const { at, textures } = (window as unknown as PageClock).__made;
				return textures >= before + after && performance.now() - at > quiet;
			},
			[madeBefore, READY_AFTER, READY_QUIET_MS] as const,
			{ polling: 250, timeout: READY_LIMIT_MS }
		)
		.catch(() => console.error("the next map did not get ready in time"));
	await page.evaluate(() => {
		const { __clock: clock } = window as unknown as PageClock;
		clock.behind += performance.now() - clock.stopped;
		clock.stopped = 0;
	});
	madeBefore = await madeSoFar();
}

const switchFloors = new Set(ZONES.map((zone) => zone.from));
const gap = Number(values.gap);
const canvas = page.locator("canvas").first();
for (let i = 0; i < sides.length; i += 1) {
	if (values.ready && i > 0 && switchFloors.has(i + 1)) {
		// biome-ignore lint/performance/noAwaitInLoops: floors are climbed one at a time, in order, like a player
		await untilReady();
	}
	// biome-ignore lint/performance/noAwaitInLoops: floors are climbed one key press at a time, in order, like a player
	await page.keyboard.press(sides[i] < 0 ? "ArrowLeft" : "ArrowRight");
	await page.evaluate((f) => {
		(window as unknown as { __floor: number }).__floor = f;
	}, i + 1);
	const path = shots.get(i + 1);
	if (path) {
		await page.waitForTimeout(Number(values.stand) * 1000);
		await canvas.screenshot({ path });
	} else {
		await page.waitForTimeout(gap);
	}
}
/** Null when the run had ended by its last floor. */
const floorShown = await page.evaluate(
	(pattern) =>
		document.body.innerText.match(new RegExp(pattern, "i"))?.[1] ?? null,
	FLOOR_SHOWN.source
);
await page.waitForTimeout(2500);

let stretches: ReturnType<typeof busyStretches> = [];
if (values.profile) {
	const { profile } = await cdp.send("Profiler.stop");
	writeFileSync(values.profile, JSON.stringify(profile));
	stretches = busyStretches(profile as unknown as CpuProfile);
}
/** The floor the climb was on at a time on the page's clock. */
const floorAt = (at: number) =>
	frames.findLast((frame) => frame[0] <= at)?.[2] ?? 0;
const medianOf = (list: number[]) =>
	[...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
type Frame = [
	at: number,
	ms: number,
	floor: number,
	kilobytes: number,
	meshes: number,
	textures: number,
];
const frames = await page.evaluate(
	() => (window as unknown as { __frames: Frame[] }).__frames
);
const longFrames = await page.evaluate(
	() => (window as unknown as { __long: LongFrame[] }).__long
);
await browser.close();

const over = frames.filter((f) => f[1] > 50);
const worst = frames.reduce((m, f) => Math.max(m, f[1]), 0);
/** Each map switch the run climbed past: its frames from a few floors
 * before to the floors after, the longest of them, the typical one, and the
 * long frames there with the time they blocked the page. */
const climbed = ZONES.filter((zone) => zone.from > 0 && zone.from <= floors);
const switches = climbed.map((zone) => {
	const low = zone.from - SWITCH_BEFORE;
	const high = zone.from + SWITCH_AFTER;
	const near = frames.filter((f) => f[2] >= low && f[2] <= high);
	const long = longFrames.filter((f) => f.floor >= low && f.floor <= high);
	const most = (at: 3 | 4 | 5) => near.reduce((m, f) => Math.max(m, f[at]), 0);
	return {
		blocking: long.reduce((sum, f) => sum + f.blocking, 0),
		floors: `${low}-${high}`,
		longest: long.reduce((m, f) => Math.max(m, f.duration), 0),
		longFrames: long,
		map: zone.map,
		over50: near.filter((f) => f[1] > 50).length,
		sent: { kilobytes: most(3), meshes: most(4), textures: most(5) },
		slowest: [...near].sort((a, b) => b[1] - a[1]).slice(0, 5),
		switchFloor: zone.from,
		typical: medianOf(near.map((f) => f[1])),
		worst: near.reduce((m, f) => Math.max(m, f[1]), 0),
	};
});
const median = medianOf(frames.map((f) => f[1]));
const result = {
	floorShown,
	frames,
	gpu,
	median,
	over50: over.length,
	stretches: stretches.map((stretch) => ({
		...stretch,
		floor: floorAt(profileAt + stretch.atMs),
	})),
	switches,
	throttle: Number(values.throttle),
	viewport: `${width}x${values.height}`,
	worst,
};
if (values.out) {
	writeFileSync(values.out, JSON.stringify(result));
}
console.log(
	JSON.stringify({ ...result, frames: frames.length, overList: over }, null, 1)
);
