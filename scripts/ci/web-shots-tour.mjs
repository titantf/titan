// The `go:` and `look:` steps of web-shots.mjs: several pages in one run, each
// looked at as a whole, so a check of twenty pages is not twenty runs.
//   go:/shop      the next page of the same site
//   look:<name>   scrolls the page once, so what loads late is there, takes the
//                 first four screens of it as <prefix>-<width>-<theme>-<name>.png
//                 and logs what may be wrong: a sideways scroll, text wider than
//                 its box, pictures that did not load and, on a phone, small
//                 things to tap. A line in the log is a hint: look at the shot.
import { join } from "node:path";

import { findWide } from "./web-shots-wide.mjs";

const PAGE_MS = 5000;
const SCREENS = 4;
const NOT_FILE_NAME = /[^\w-]/g;
const PHONE_WIDTH = 600;
const TOUR_STEP = /^(go|look):/;

async function go(page, name, path) {
	const answer = await page.goto(new URL(path, page.url()).href, {
		timeout: 60_000,
		waitUntil: "domcontentloaded",
	});
	await page.waitForTimeout(PAGE_MS);
	console.log(`${name}: ${path} answered ${answer?.status()}, ${page.url()}`);
}

/** In the page: cut text, broken pictures and, for a finger, small targets. */
function findFaults(finger) {
	const seen = (node) => {
		const box = node.getBoundingClientRect();
		return (
			box.width > 1 &&
			box.height > 1 &&
			node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
		);
	};
	const words = (node) =>
		(node.innerText || node.ariaLabel || node.title || "")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 60);
	const cut = [];
	const broken = [];
	const small = [];
	for (const node of document.body.querySelectorAll("*")) {
		const own = [...node.childNodes].some(
			(child) => child.nodeType === Node.TEXT_NODE && child.data.trim()
		);
		if (own && getComputedStyle(node).overflow !== "visible" && seen(node)) {
			const wide = node.scrollWidth - node.clientWidth;
			const tall = node.scrollHeight - node.clientHeight;
			if (wide > 1 || tall > 4) {
				cut.push(`cut by ${wide}x${tall}: "${words(node)}"`);
			}
		}
	}
	for (const image of document.images) {
		if (image.complete && image.naturalWidth === 0 && seen(image)) {
			broken.push(`broken picture: ${image.currentSrc.slice(0, 140)}`);
		}
	}
	for (const node of finger
		? document.querySelectorAll("button, a[href], [role=tab], input")
		: []) {
		const box = node.getBoundingClientRect();
		const inText = getComputedStyle(node).display === "inline";
		if (!inText && seen(node) && Math.min(box.width, box.height) < 24) {
			small.push(
				`small target ${Math.round(box.width)}x${Math.round(box.height)}: "${words(node)}"`
			);
		}
	}
	return [cut, broken, small].flatMap((list) =>
		[...new Set(list)].slice(0, 12)
	);
}

async function look(page, name, label, out) {
	const { height, width } = page.viewportSize();
	for (let screen = 1; screen <= SCREENS; screen += 1) {
		await page.evaluate((y) => window.scrollTo(0, y), screen * height);
		await page.waitForTimeout(400);
	}
	await page.evaluate(() => window.scrollTo(0, 0));
	await page.waitForTimeout(600);
	const wide = await page.evaluate(findWide);
	const faults = await page.evaluate(findFaults, width < PHONE_WIDTH);
	const full = await page.evaluate(() => document.documentElement.scrollHeight);
	await page.screenshot({
		clip: { height: Math.min(full, SCREENS * height), width, x: 0, y: 0 },
		fullPage: true,
		path: join(out, `${name}-${label.replace(NOT_FILE_NAME, "-")}.png`),
	});
	console.log(
		[
			`${name}: look ${label}, page ${wide.page}`,
			...wide.found,
			...faults,
		].join("\n  ")
	);
}

/** The sizes of a tour side by side; anything else in turn, so a measured time stays true. */
export async function eachSize(sizes, steps, shoot) {
	if (steps.length > 0 && steps.every((step) => TOUR_STEP.test(step))) {
		await Promise.all(sizes.map(shoot));
		return;
	}
	for (const size of sizes) {
		await shoot(size);
	}
}

export const tour = (out) => ({
	go,
	look: (page, name, label) => look(page, name, label, out),
});
