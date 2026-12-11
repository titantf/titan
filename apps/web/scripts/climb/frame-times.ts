/**
 * Plays today's climb tower in Chromium and records every frame's time, to
 * measure the map switches and to shoot the climber at chosen floors.
 *
 *   bun scripts/climb/frame-times.ts --url http://localhost:3001/arcade/climb \
 *     --width 1440 --height 900 --floors 120 --out climb-1440.json \
 *     [--throttle 4] [--shot 108:before-108.png] [--stand 3] \
 *     [--profile climb.cpuprofile] [--assets D:/tf-assets]
 *
 * --throttle slows the CPU the way Chrome's DevTools does (a throttled
 * desktop profile, not a real phone). --shot takes a picture once the
 * climber stands on that floor; --stand keeps him there that many seconds
 * before the run goes on. --profile writes a CPU profile of the run.
 * --assets answers the page's /assets/tf/* requests from that folder (the
 * asset tool's output), for a dev server started without ASSETS_DIR. The
 * page runs with the machine's GPU.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import {
	dailyNumber,
	dailySeed,
	makeCourse,
} from "@hype/contracts/climb-engine";
import { chromium } from "@playwright/test";

const { values } = parseArgs({
	options: {
		assets: { type: "string" },
		floors: { default: "120", type: "string" },
		gap: { default: "190", type: "string" },
		height: { default: "900", type: "string" },
		out: { type: "string" },
		profile: { type: "string" },
		shot: { multiple: true, type: "string" },
		stand: { default: "2", type: "string" },
		throttle: { default: "1", type: "string" },
		url: { default: "http://localhost:3001/arcade/climb", type: "string" },
		width: { default: "1440", type: "string" },
	},
});

const FLOOR_SHOWN = /FLOOR\s+(?<floor>\d+)/u;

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
	args: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization"],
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
const ASSET_PATH = /\/assets\/tf\/(?<path>.+)$/u;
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
}
const cdp = await page.context().newCDPSession(page);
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
	// biome-ignore lint/performance/useDomNodeTextContent: innerText is meant: only text the page actually renders counts
	() => !document.body.innerText.includes("Loading"),
	null,
	{
		timeout: 120_000,
	}
);
await page.waitForTimeout(1500);
if (Number(values.throttle) > 1) {
	await cdp.send("Emulation.setCPUThrottlingRate", {
		rate: Number(values.throttle),
	});
}

await page.evaluate(() => {
	const w = window as unknown as {
		__frames: [number, number, number][];
		__floor: number;
	};
	w.__frames = [];
	w.__floor = 0;
	let last = performance.now();
	const tick = (t: number) => {
		w.__frames.push([
			Math.round(t),
			Math.round((t - last) * 10) / 10,
			w.__floor,
		]);
		last = t;
		requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
});
if (values.profile) {
	await cdp.send("Profiler.enable");
	await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
	await cdp.send("Profiler.start");
}
await page.getByRole("button", { name: "Climb today's tower" }).click();
await page.waitForTimeout(500);

const gap = Number(values.gap);
const canvas = page.locator("canvas").first();
for (let i = 0; i < sides.length; i += 1) {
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
await page.waitForTimeout(2500);

if (values.profile) {
	const { profile } = await cdp.send("Profiler.stop");
	writeFileSync(values.profile, JSON.stringify(profile));
}
const frames = await page.evaluate(
	() => (window as unknown as { __frames: [number, number, number][] }).__frames
);
const floorShown = await page.evaluate(
	(pattern) =>
		// biome-ignore lint/performance/useDomNodeTextContent: innerText is meant: only text the page actually renders counts
		document.body.innerText.match(new RegExp(pattern, "u"))?.[1] ?? null,
	FLOOR_SHOWN.source
);
await browser.close();

const over = frames.filter((f) => f[1] > 50);
const worst = frames.reduce((m, f) => Math.max(m, f[1]), 0);
const result = {
	floorShown,
	frames,
	gpu,
	over50: over.length,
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
