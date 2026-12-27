// Drives the real Safari of an iPad or iPhone simulator with real touches (the
// iPad Safari workflow, .github/workflows/ipad.yml, #2888), through Apple's own
// safaridriver. Signed out, on the live site. Writes PNGs to `IPAD_OUT`.
//
// `IPAD_STEPS`, split by ";;":
//   open:<path>          a page of titan.tf
//   tap:<css>            a finger's tap in its middle; text=<words> finds a
//                        button or link by the start of its words
//   pull:<css>           a finger pulls it down 260 px and lets go
//   swipe:<px>           a finger moves the page (below 0: down the page)
//   check:<label>        does the page scroll by finger? Logs ok or STUCK with
//                        what lies over the page and what locks it
//   away                 another app to the front, then Safari again
//   back                 the browser's Back
//   key:<text>           type into the field that has the focus
//   js:<code>            run it in the page and log what it returns
//   shot:<name>          a picture
//   wait:<ms>            wait
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const SITE = "https://titan.tf";
const DRIVER = "http://127.0.0.1:4723";
const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const out = process.env.IPAD_OUT || "ipad";
const device = process.env.IPAD_DEVICE || "iPad mini";
const steps = (process.env.IPAD_STEPS ?? "")
	.split(";;")
	.map((step) => step.trim())
	.filter(Boolean);
mkdirSync(out, { recursive: true });

const simctl = (...args) =>
	execFileSync("xcrun", ["simctl", ...args], { encoding: "utf8" });

/** The newest simulator whose name starts like `device`. */
function findDevice() {
	const { devices } = JSON.parse(simctl("list", "devices", "available", "-j"));
	const found = Object.entries(devices)
		.flatMap(([runtime, list]) => list.map((one) => ({ ...one, runtime })))
		.filter(({ name }) => name.startsWith(device))
		.sort((a, b) =>
			b.runtime.localeCompare(a.runtime, "en", { numeric: true })
		);
	if (!found[0]) {
		throw new Error(`no simulator "${device}"`);
	}
	return found[0];
}

let session = "";
async function ask(method, path, body) {
	const res = await fetch(`${DRIVER}${session}${path}`, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers: { "content-type": "application/json" },
		method,
		signal: AbortSignal.timeout(180_000),
	});
	const { value } = await res.json();
	if (!res.ok) {
		throw new Error(`${path}: ${JSON.stringify(value).slice(0, 300)}`);
	}
	return value;
}
const run = (script, ...args) => ask("POST", "/execute/sync", { args, script });

/** One finger: down at the first point, over the others, up at the last. */
async function finger(points, ms) {
	const [first, ...rest] = points;
	const move = ([x, y], duration) => ({
		duration,
		origin: "viewport",
		type: "pointerMove",
		x: Math.round(x),
		y: Math.round(y),
	});
	await ask("POST", "/actions", {
		actions: [
			{
				actions: [
					move(first, 0),
					{ button: 0, type: "pointerDown" },
					{ duration: 60, type: "pause" },
					...rest.map((point) => move(point, Math.round(ms / rest.length))),
					{ button: 0, type: "pointerUp" },
				],
				id: "finger",
				parameters: { pointerType: "touch" },
				type: "pointer",
			},
		],
	});
	await ask("DELETE", "/actions").catch(() => undefined);
}

/** In the page: the middle of what a step names, brought on screen. */
const PLACE = `
	const [what] = arguments;
	const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
	const words = what.startsWith("text=") ? what.slice(5).toLowerCase() : null;
	const all = words
		? [...document.querySelectorAll("a,button,[role=button],[role=menuitem],[role=tab]")].filter((el) =>
			(el.getAttribute("aria-label") || el.textContent).trim().toLowerCase().startsWith(words))
		: [...document.querySelectorAll(what)];
	const inWindow = (el) => el.closest("[role=dialog]") ? 1 : 0;
	const el = all.filter(shown).sort((a, b) => inWindow(b) - inWindow(a))[0];
	if (!el) return null;
	let box = el.getBoundingClientRect();
	if (box.top < 60 || box.bottom > innerHeight - 90) {
		el.scrollIntoView({ block: "center", behavior: "instant" });
		box = el.getBoundingClientRect();
	}
	return [box.left + box.width / 2, box.top + box.height / 2];
`;
async function place(what) {
	for (let tries = 0; tries < 20; tries += 1) {
		const at = await run(PLACE, what);
		if (at) {
			return at;
		}
		await sleep(500);
	}
	throw new Error(`no ${what}`);
}

/** In the page: where it is, and what could hold it. */
const LOOK = `
	const html = document.documentElement;
	const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
	const over = [...document.querySelectorAll("body *")].filter((el) => {
		const style = getComputedStyle(el);
		const box = el.getBoundingClientRect();
		return style.position === "fixed" && box.width > innerWidth * 0.8 && box.height > innerHeight * 0.8;
	}).map((el) => [el.tagName, el.dataset.slot, String(el.className).slice(0, 40), getComputedStyle(el).pointerEvents, getComputedStyle(el).opacity].join("|"));
	return {
		at: at && at.tagName + "." + String(at.className).slice(0, 50),
		body: document.body.getAttribute("style"),
		bodyOverflow: getComputedStyle(document.body).overflowY,
		height: html.scrollHeight,
		html: html.getAttribute("style"),
		htmlOverflow: getComputedStyle(html).overflowY,
		over,
		scale: visualViewport.scale,
		size: [innerWidth, innerHeight],
		url: location.pathname + location.search,
		windows: [...document.querySelectorAll("[role=dialog],[role=alertdialog]")].map((el) => el.dataset.slot + (el.hasAttribute("data-open") ? " open" : " closed")),
		y: Math.round(scrollY),
	};
`;

async function swipe(distance) {
	const [width, height] = await run("return [innerWidth, innerHeight]");
	const from = height / 2 - distance / 2;
	const at = (part) => [width / 2, from + distance * part];
	await finger([0, 0.25, 0.5, 0.75, 1].map(at), 250);
	await sleep(1200);
}

let stuck = 0;
let failed = 0;
let shots = 0;
async function shot(name) {
	shots += 1;
	const file = `${String(shots).padStart(2, "0")}-${name.replace(/\W+/g, "-")}.png`;
	writeFileSync(
		join(out, file),
		Buffer.from(await ask("GET", "/screenshot"), "base64")
	);
}

async function check(label) {
	const before = await run(LOOK);
	await swipe(before.y > 300 ? 300 : -300);
	const { y } = await run("return { y: Math.round(scrollY) }");
	const moves = Math.abs(y - before.y) > 20;
	stuck += moves ? 0 : 1;
	console.log(
		`${moves ? "ok   " : "STUCK"} ${label}: ${before.y} -> ${y} ${JSON.stringify(before)}`
	);
	await shot(`${label}${moves ? "" : "-STUCK"}`);
}

const STEPS = {
	away: async () => {
		simctl("launch", "booted", "com.apple.Preferences");
		await sleep(4000);
		simctl("launch", "booted", "com.apple.mobilesafari");
		await sleep(4000);
	},
	back: async () => {
		await run("history.back()");
		await sleep(2500);
	},
	check,
	js: async (code) => console.log(`js: ${JSON.stringify(await run(code))}`),
	key: async (text) => {
		const focused = await ask("GET", "/element/active");
		await ask("POST", `/element/${focused[ELEMENT]}/value`, { text });
		await sleep(1000);
	},
	open: async (path) => {
		await ask("POST", "/url", { url: new URL(path, SITE).href });
		await sleep(6000);
	},
	pull: async (what) => {
		const [x, y] = await place(what);
		await finger(
			[0, 40, 90, 150, 210, 260].map((dy) => [x, y + dy]),
			300
		);
		await sleep(1500);
	},
	shot,
	swipe: (distance) => swipe(Number(distance)),
	tap: async (what) => {
		await finger([await place(what)], 0);
		await sleep(1800);
	},
	wait: (ms) => sleep(Number(ms)),
};

const ipad = findDevice();
const { udid } = ipad;
console.log(`${ipad.name}, ${ipad.runtime.split(".").at(-1)}`);
simctl("boot", udid);
simctl("bootstatus", udid, "-b");
execFileSync("sudo", ["safaridriver", "--enable"]);
const driver = spawn("safaridriver", ["-p", "4723"], { stdio: "inherit" });
try {
	await sleep(3000);
	const { sessionId } = await ask("POST", "/session", {
		capabilities: {
			alwaysMatch: {
				browserName: "Safari",
				platformName: "iOS",
				"safari:deviceUDID": udid,
				"safari:useSimulator": true,
			},
		},
	});
	session = `/session/${sessionId}`;
	for (const step of steps) {
		const [, kind, rest = ""] = /^([a-z]+)(?::([\s\S]*))?$/.exec(step) ?? [];
		try {
			if (!STEPS[kind]) {
				throw new Error("no such step");
			}
			await STEPS[kind](rest);
		} catch (error) {
			failed += 1;
			console.log(`FAILED ${step}: ${String(error).slice(0, 400)}`);
			await shot(`failed-${step}`).catch(() => undefined);
		}
	}
	await ask("DELETE", "").catch(() => undefined);
} finally {
	driver.kill();
}
console.log(`${stuck} stuck, ${failed} steps failed`);
process.exit(stuck + failed > 0 ? 1 : 0);
