// Proof shots of a live titan.tf page (the Web shots workflow,
// .github/workflows/web-shots.yml): 1440 and 390 wide, light and dark,
// signed out. Each shot is the top of the page; with `SHOT_SELECTOR`, also
// the page scrolled to that element and the element alone. Writes PNGs to
// `SHOT_OUT` (default ./shots). Everything below is optional, off by default.
//
// `SHOT_CLICK`: steps before the shot, split by ";;". A plain selector is
// clicked, then 1.5 s pass, so an open menu or drawer can be shot; one not
// shown at a size is skipped. The other steps:
//   click:<selector>     click and go on at once (to shoot a moving scene)
//   hold:<selector>      a finger's long press (opens the item or player card on a phone)
//   press:<selector>     Enter on it (also a button that says it is disabled)
//   hover:<selector>     the mouse over it (opens the item card on a desktop)
//   wait:<ms>            wait
//   wait-for:<selector>  wait until it shows (30 s at most)
//   scroll:<selector>    bring it to the top of the page
//   shot:<name>          a shot now, as <prefix>-<width>-<theme>-<name>.png
//   type:<text>          type into the field that was clicked last
//   tune:<selector>      give a file field a 40 s made-up tune (test-tune.wav)
//   drag:<a> -> <b>      drag a past b, by mouse or, on a phone, by finger
//   tap:<a> -> <css>     click a, log the ms until the css selector is on screen
//   touch:<selector>     a finger's tap in it; leads:<selector> logs where a link goes
//   turn                 the device on its side, or back; text:24 larger browser text
//   picture:<selector>   give a file field a picture of a map
//   reload               load the page again
//   cpu:<times>          a slower processor (4: a mid-range phone, 1: its own speed)
//   css:<rules>          styles on top, to try a change that is not live yet
//   net:<KB per second>  a slow line from now on; 0 is no internet at all
//   back                 the browser's Back, then log the address; away: the mouse off the page, no hover card
//   measure:<selector>   log its box in px and as a share of the screen
//   store:<key>=<value>  a value the page remembers in localStorage; reload next
//   theme:<id>           a site theme on, launched or not (mann-co)
//   smooth:<selector>    scroll its list, log the frames a second, how busy it was
//   restyle:<selector>   grow the feed, log what one element added there costs
//   frames:<ms>          log the frames a second; profile:<ms> what the scripts do
//   wide                 log what sticks out past the right edge; go:/shop and look:<name> (web-shots-tour.mjs)
//   double:<selector>    a double click
//   refetch              ask the API again, so test data replaces the server's
//
// `SHOT_OPTIONS`, split by spaces: save-data (navigator.connection.saveData),
// reduced-motion, no-webgl, lite (low performance mode on), lite-auto (its
// "Auto" may look at this browser, as it does for a player), quiet (the quiet
// look on; it works with lite), video (a .webm per size and theme) and requests
// (a .txt with every request; three.js and .glb files marked "3D"), gpu (on a
// machine with a graphics card, for the pace of a 3D scene).
//
// `SHOT_ZONE`: the time zone of the browser ("Asia/Singapore"); empty is UTC.
// The option fill: `shot:` lays the `SHOT_SELECTOR` element over the window.
//
// `SHOT_FIXTURES`: names from web-shots-fixtures.mjs, split by spaces. Those
// API paths are answered with test data inside this browser. While it is on
// no write leaves the browser: a POST, PUT, PATCH or DELETE is answered or
// blocked, to any host, and sockets, beacons and service workers are cut.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script in the Playwright image; the repo never does
import { chromium } from "playwright-core";

import { fixturesFor } from "./web-shots-fixtures.mjs";
import { browserFor, frames } from "./web-shots-gpu.mjs";
import { hands } from "./web-shots-hands.mjs";
import { keepPictures } from "./web-shots-kept-pictures.mjs";
import {
	changePage,
	liveJson,
	readAsPlayer,
	readFor,
	sentBy,
} from "./web-shots-reads.mjs";
import { watchErrors } from "./web-shots-redrawn.mjs";
import { restyle } from "./web-shots-restyle.mjs";
import { wearSiteTheme } from "./web-shots-site-theme.mjs";
import { smooth } from "./web-shots-smooth.mjs";
import { cpu, net, profile, tap } from "./web-shots-speed.mjs";
import { eachSize, tour } from "./web-shots-tour.mjs";
import { testTune } from "./web-shots-tune.mjs";
import { findWide } from "./web-shots-wide.mjs";
import { hover, windowShot } from "./web-shots-window.mjs";

const WORDS = /[\s,]+/;
const NOT_FILE_NAME = /[^\w-]/g;
const ANY_SOCKET = /.*/;
const listOf = (text, split) =>
	(text ?? "")
		.split(split)
		.map((part) => part.trim())
		.filter(Boolean);

const url = process.env.SHOT_URL ?? "";
const selector = process.env.SHOT_SELECTOR ?? "";
const steps = listOf(process.env.SHOT_CLICK, ";;");
const options = new Set(listOf(process.env.SHOT_OPTIONS, WORDS));
const fixtureNames = listOf(process.env.SHOT_FIXTURES, WORDS);
const prefix = (process.env.SHOT_PREFIX || "shot").replace(NOT_FILE_NAME, "-");
const out = process.env.SHOT_OUT || "shots";
const filled = options.has("fill") ? selector : "";

const OPTIONS = [
	"fill",
	"gpu",
	"lite",
	"lite-auto",
	"no-webgl",
	"quiet",
	"reduced-motion",
	"requests",
	"save-data",
	"video",
];

if (!/^https:\/\/([a-z0-9-]+\.)?titan\.tf(\/|$)/.test(url)) {
	console.error(`SHOT_URL must be an https://titan.tf address, got "${url}"`);
	process.exit(64);
}
for (const option of options) {
	if (!OPTIONS.includes(option)) {
		console.error(`no option "${option}" (${OPTIONS.join(", ")})`);
		process.exit(64);
	}
}
// A wrong name fails here, before any page loads.
fixturesFor(fixtureNames);
mkdirSync(out, { recursive: true });

const DEFAULT_SIZES = [
	{ height: 900, phone: false, width: 1440 },
	{ height: 844, phone: true, width: 390 },
];

/**
 * `SHOT_SIZES`, optional: "1440x900,820x1180,390x844". Under 600 wide is a
 * phone (touch, 2x); a tablet or a launcher window is shot like a desktop.
 */
const SIZE_PART = /^\s*(\d{3,4})x(\d{3,4})\s*$/;

function sizesOf(text) {
	const sizes = [];
	for (const part of text.split(",")) {
		const match = SIZE_PART.exec(part);
		if (match) {
			const width = Number(match[1]);
			sizes.push({ height: Number(match[2]), phone: width < 600, width });
		}
	}
	return sizes.length > 0 ? sizes : DEFAULT_SIZES;
}

const SIZES = sizesOf(process.env.SHOT_SIZES ?? "");
const SETTLE_MS = 6000;
/** Past the longest staleTime of the server-rendered queries (30 s). */
const STALE_MS = 31_000;

let missing = 0;
let leaked = 0;
/** In the page, before its own code: what the browser says about itself. */
function setUpPage({ asPlayer, cutOff, saveData, theme }) {
	if (asPlayer) {
		Object.defineProperty(navigator, "webdriver", { get: () => false });
	}
	// next-themes reads its choice from localStorage "theme".
	localStorage.setItem("theme", theme);
	if (saveData) {
		const connection = navigator.connection ?? new EventTarget();
		Object.defineProperty(connection, "saveData", { get: () => true });
		Object.defineProperty(navigator, "connection", { get: () => connection });
	}
	if (cutOff) {
		navigator.sendBeacon = () => true;
	}
}

/** Who is signed in; a set that answers it brings its own test player. */
const VIEWER = "/api/core/viewer";

/** Answers with test data, blocks every other write, lets reads through. */
async function answerInBrowser(context, name) {
	const { keepsPictures, pages, reads, setUps, writes } =
		fixturesFor(fixtureNames);
	const signedIn = Object.hasOwn(reads, VIEWER);
	await context.routeWebSocket(ANY_SOCKET, () => {
		// Never connected: the page sees an open socket with nothing on it.
	});
	await context.route("**/*", async (route) => {
		const request = route.request();
		const method = request.method();
		const { hostname, pathname, searchParams } = new URL(request.url());
		const own = hostname === "titan.tf";
		if (own && pages.length > 0 && request.resourceType() === "document") {
			await changePage(route, pages);
			return;
		}
		if (method === "GET" || method === "HEAD") {
			const read = own ? readFor(reads, pathname) : null;
			if (!read) {
				// A live stream (EventSource) never ends, so it goes straight on.
				const stream = request.resourceType() === "eventsource";
				if (own && signedIn && !stream && pathname.startsWith("/api/")) {
					await readAsPlayer(route, name, pathname);
				} else {
					await route.continue();
				}
				return;
			}
			// The page can close while this read is on its way.
			const live = await liveJson(route);
			if (live === undefined) {
				console.log(`${name}: ${method} ${pathname} was not read`);
				await route.abort().catch(() => undefined);
				return;
			}
			const answer = await read(live, searchParams, pathname);
			await route.fulfill({ json: answer }).catch(() => undefined);
			console.log(`${name}: ${method} ${pathname} answered with test data`);
			return;
		}
		for (const write of own ? writes : []) {
			const match = write.method === method && write.path.exec(pathname);
			if (match) {
				await route.fulfill({
					json: await write.answer(match, sentBy(request)),
					status: write.status ?? 200,
				});
				console.log(`${name}: ${method} ${pathname} answered with test data`);
				return;
			}
		}
		console.log(`${name}: ${method} ${hostname}${pathname} blocked`);
		await route.abort("blockedbyclient");
	});
	if (keepsPictures) {
		await keepPictures(context, name);
	}
	await Promise.all(setUps.map((setUp) => setUp(context, name)));
}

const THREE_JS = /THREE\.WebGLRenderer/;
const MODEL_FILE = /\.(glb|gltf)$/;

/** "3D" for a model file or a script that holds three.js. */
async function markOf(response, pathname) {
	if (MODEL_FILE.test(pathname)) {
		return "3D";
	}
	if (response.request().resourceType() !== "script") {
		return "";
	}
	const text = await response.text().catch(() => "");
	return THREE_JS.test(text) ? "3D" : "";
}

/** Notes every answer, and counts a write a server answered (never, with test data). */
function watchRequests(context) {
	const lines = [];
	const pending = [];
	const note = async (response) => {
		const request = response.request();
		const method = request.method();
		const { hostname, pathname } = new URL(response.url());
		const mark = await markOf(response, pathname);
		lines.push(
			`${mark.padEnd(3)}${method} ${response.status()} ${request.resourceType()} ${hostname}${pathname}`
		);
		if (fixtureNames.length > 0 && method !== "GET" && method !== "HEAD") {
			const server = await response.serverAddr().catch(() => null);
			if (server) {
				leaked += 1;
				console.error(`${method} ${hostname}${pathname} reached a server`);
			}
		}
	};
	context.on("response", (response) => {
		pending.push(note(response).catch(() => undefined));
	});
	return async () => {
		await Promise.all(pending);
		return lines;
	};
}

async function measure(page, name, target) {
	const box = await page.locator(target).first().boundingBox();
	const screen = page.viewportSize();
	if (!(box && screen)) {
		missing += 1;
		console.error(`${name}: nothing to measure at "${target}"`);
		return;
	}
	const share = Math.round((box.height / screen.height) * 1000) / 10;
	console.log(
		`${name}: "${target}" is ${Math.round(box.width)}x${Math.round(box.height)} at ${Math.round(box.x)},${Math.round(box.y)}, ${share}% of the screen's height`
	);
}

const STEPS = {
	...{ ...hands, ...tour(out) },
	away: (page) => page.mouse.move(0, page.viewportSize().height - 1),
	back: async (page, name) => {
		await page.goBack({ timeout: 30_000, waitUntil: "domcontentloaded" });
		await page.waitForTimeout(3000);
		console.log(`${name}: back on ${page.url()}`);
	},
	cpu,
	css: (page, _name, content) => page.addStyleTag({ content }),
	click: (page, _name, target) =>
		page.locator(target).first().click({ timeout: 10_000 }),
	frames,
	// A long press on a phone, which opens the item card or the player card.
	hold: async (page, _name, target) => {
		const node = page.locator(target).first();
		await node.scrollIntoViewIfNeeded({ timeout: 10_000 });
		const box = await node.boundingBox();
		await node.dispatchEvent("pointerdown", {
			clientX: box.x + box.width / 2,
			clientY: box.y + box.height / 2,
			pointerType: "touch",
		});
		// The player card listens to the touch itself.
		await node.dispatchEvent("touchstart");
	},
	hover,
	measure,
	net,
	press: (page, _name, target) =>
		page.locator(target).first().press("Enter", { timeout: 10_000 }),
	profile,
	refetch: async (page, _name, _target, loadedAt) => {
		const left = loadedAt + STALE_MS - Date.now();
		await page.waitForTimeout(Math.max(0, left));
		await page.evaluate(() => {
			window.dispatchEvent(new Event("offline"));
			window.dispatchEvent(new Event("online"));
		});
		await page.waitForTimeout(3000);
	},
	reload: async (page) => {
		await page.reload({ timeout: 60_000, waitUntil: "domcontentloaded" });
		await page.waitForTimeout(SETTLE_MS);
	},
	scroll: (page, _name, target) =>
		page
			.locator(target)
			.first()
			.evaluate((node) =>
				node.scrollIntoView({ behavior: "instant", block: "start" })
			),
	restyle,
	shot: (page, name, label) =>
		windowShot(
			page,
			join(out, `${name}-${label.replace(NOT_FILE_NAME, "-")}.png`),
			filled
		),
	smooth,
	store: (page, _name, pair) =>
		page.evaluate(([key, ...value]) => {
			localStorage.setItem(key, value.join("="));
		}, pair.split("=")),
	tap,
	theme: wearSiteTheme,
	tune: (page, _name, target) =>
		page
			.locator(target)
			.first()
			.setInputFiles(
				{ buffer: testTune(), mimeType: "audio/wav", name: "test-tune.wav" },
				{ timeout: 10_000 }
			),
	type: (page, _name, text) => page.keyboard.type(text, { delay: 40 }),
	wait: (page, _name, ms) => page.waitForTimeout(Number(ms)),
	"wait-for": (page, _name, target) =>
		page.locator(target).first().waitFor({ timeout: 30_000 }),
	wide: async (page, name) => {
		const { found, page: width } = await page.evaluate(findWide);
		console.log([`${name}: page ${width}`, ...found].join("\n  "));
	},
};
const NAMED_STEP = new RegExp(`^(${Object.keys(STEPS).join("|")})(?::(.+))?$`);

async function takeStep(page, name, step, loadedAt) {
	const named = NAMED_STEP.exec(step);
	if (named) {
		try {
			await STEPS[named[1]](page, name, named[2] ?? "", loadedAt);
		} catch (error) {
			missing += 1;
			console.error(
				`${name}: "${step}" failed (${String(error).slice(0, 160)})`
			);
		}
		return;
	}
	const target = page.locator(step).first();
	if (await target.isVisible()) {
		await target.click({ timeout: 10_000 });
		await page.waitForTimeout(1500);
	} else {
		console.log(`${name}: "${step}" not shown, skipped`);
	}
}

async function shootElement(page, name) {
	const target = page.locator(selector).first();
	try {
		await target.scrollIntoViewIfNeeded({ timeout: 10_000 });
		await page.waitForTimeout(1500);
		await page.screenshot({ path: join(out, `${name}-in-place.png`) });
		await target.screenshot({ path: join(out, `${name}-element.png`) });
	} catch (error) {
		missing += 1;
		console.error(`${name}: no "${selector}" (${String(error).slice(0, 160)})`);
	}
}

/** What `SHOT_OPTIONS` and `SHOT_FIXTURES` change in the browser context. */
function contextExtras(viewport) {
	return {
		...(options.has("reduced-motion") ? { reducedMotion: "reduce" } : {}),
		...(options.has("video")
			? { recordVideo: { dir: join("/tmp", "shots-video"), size: viewport } }
			: {}),
		...(fixtureNames.length > 0 ? { serviceWorkers: "block" } : {}),
		...(process.env.SHOT_ZONE ? { timezoneId: process.env.SHOT_ZONE } : {}),
	};
}

async function shoot(chrome, theme, size) {
	const name = `${prefix}-${size.width}-${theme}`;
	const viewport = { height: size.height, width: size.width };
	const context = await chrome.newContext({
		colorScheme: theme,
		deviceScaleFactor: size.phone ? 2 : 1,
		hasTouch: size.phone,
		isMobile: size.phone,
		// A visitor's own browser lets a press copy; this one asks first.
		permissions: ["clipboard-write"],
		viewport,
		...contextExtras(viewport),
	});
	const look = [
		...(options.has("lite") ? ["lite=on"] : []),
		...(options.has("quiet") ? ["quiet=1"] : []),
	].join("&");
	if (look) {
		await context.addCookies([
			{ name: "titan-look", url: new URL(url).origin, value: look },
		]);
	}
	await context.addInitScript(setUpPage, {
		asPlayer: options.has("lite-auto"),
		cutOff: fixtureNames.length > 0,
		saveData: options.has("save-data"),
		theme,
	});
	const watched = options.has("requests") || fixtureNames.length > 0;
	const requests = watched ? watchRequests(context) : null;
	if (fixtureNames.length > 0) {
		await answerInBrowser(context, name);
	}
	const page = await context.newPage();
	await watchErrors(page, name);
	await page.goto(url, { timeout: 60_000, waitUntil: "domcontentloaded" });
	const loadedAt = Date.now();
	await page.waitForTimeout(SETTLE_MS);
	for (const step of steps) {
		await takeStep(page, name, step, loadedAt);
	}
	await page.screenshot({ path: join(out, `${name}.png`) });
	if (selector) {
		await shootElement(page, name);
	}
	if (requests && options.has("requests")) {
		const lines = await requests();
		const heavy = lines.filter((line) => line.startsWith("3D")).length;
		const summary = `${lines.length} requests, ${heavy} of them 3D (three.js or a model)`;
		console.log(`${name}: ${summary}`);
		writeFileSync(
			join(out, `${name}-requests.txt`),
			`${[summary, ...lines].join("\n")}\n`
		);
	}
	const video = page.video();
	await context.close();
	await video?.saveAs(join(out, `${name}.webm`));
}

const browser = await chromium.launch(browserFor(options));
for (const theme of ["light", "dark"]) {
	await eachSize(SIZES, steps, (size) => shoot(browser, theme, size));
}
await browser.close();
console.log(
	`shots in ${out}${missing ? `, ${missing} without the element` : ""}`
);
if (leaked > 0) {
	console.error(`${leaked} writes reached a server while test data was on`);
	process.exit(1);
}
