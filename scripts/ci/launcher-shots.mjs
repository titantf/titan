// Shoots the running Titan Launcher through WebView2's debugging port, page by
// page, light and dark, at twice the size (.github/workflows/launcher-shots.yml).
// A titan.tf page inside the launcher is a second webview over the window's
// page area: it is shot too (`-site`), and places.json says where it sits.
// SHOT_WEB=true adds the same page in Edge (`-web`), to compare them.
// The Play page is shot again at its server rows (`-rows-site`, `-rows-web`),
// and the log names each row's picture.
// `launcher-shots.mjs theme light` only switches the theme and goes home
// (launcher-desktop-shots.ps1). `launcher-shots.mjs update` waits until the
// launcher (UPDATE_FROM) has downloaded the new release by itself, presses its
// "Restart to update" and expects UPDATE_TO to open.
import { writeFile } from "node:fs/promises";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

const OUT = process.env.SHOT_OUT ?? "shots";
const PAGES = (process.env.SHOT_PAGES || "home").split(/\s+/u).filter(Boolean);
const [WIDTH, HEIGHT] = (process.env.SHOT_SIZE || "1180x760")
	.split("x")
	.map(Number);
const SCALE = 2;
const PORT = "http://127.0.0.1:9222";
const START_MS = 60_000;
/** The first check comes 20 s after the start, then the download. */
const UPDATE_MS = 240_000;
const SETTLE_MS = 5000;
const SITE_SETTLE_MS = 9000;

/** A list further down a titan.tf page that gets its own picture. */
const LISTS = { "site/servers": "#servers-title" };
const LIST_SETTLE_MS = 3000;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(what, read, wait = START_MS) {
	const end = Date.now() + wait;
	let last;
	while (Date.now() < end) {
		try {
			const value = await read();
			if (value) {
				return value;
			}
		} catch (error) {
			last = error;
		}
		await sleep(500);
	}
	throw new Error(`${what} did not show: ${last ?? "timeout"}`);
}

let browser = await until("the launcher", () => chromium.connectOverCDP(PORT));
const pages = () => browser.contexts().flatMap((context) => context.pages());
const find = (test) => pages().find((page) => test(new URL(page.url())));
const isSite = (url) => url.hostname === "titan.tf";

const isWindow = (url) => url.hostname === "tauri.localhost";
let main = await until("the window", () => find(isWindow));

/** Rust keeps the theme: the stored one only counts until Rust has one. */
async function show(theme, hash) {
	await main.evaluate(
		async ([appearance, next]) => {
			await window.__TAURI_INTERNALS__.invoke("update_settings", {
				patch: { appearance },
			});
			localStorage.setItem("theme", appearance);
			// The picture outlives the holiday.
			localStorage.setItem("seasonal-effects", "off");
			location.hash = next;
			setTimeout(() => location.reload(), 50);
		},
		[theme, hash]
	);
	await sleep(SETTLE_MS);
	const shown = await main.evaluate(() =>
		document.documentElement.classList.contains("dark") ? "dark" : "light"
	);
	if (shown !== theme) {
		throw new Error(`the launcher is ${shown}, not ${theme}`);
	}
}

/** Brings the page's list to the top; false when the page has none. */
async function toList(page, name) {
	const title = LISTS[name];
	if (!title) {
		return false;
	}
	await page.evaluate((selector) => {
		document
			.querySelector(selector)
			.scrollIntoView({ behavior: "instant", block: "start" });
	}, title);
	await sleep(LIST_SETTLE_MS);
	const rows = await page.evaluate((selector) => {
		const section = document.querySelector(selector).closest("section");
		return [...section.querySelectorAll("li")].map((row) => ({
			pictures: [...row.querySelectorAll("img")]
				.filter((image) => image.naturalWidth > 0)
				.map((image) => image.currentSrc),
			text: row.innerText.replaceAll(/\s+/gu, " ").slice(0, 90),
		}));
	}, title);
	if (rows.length === 0) {
		throw new Error(`${name} shows no rows`);
	}
	for (const row of rows) {
		console.log(row.text, row.pictures.join(" ") || "no picture");
	}
	return true;
}

/** The same page of titan.tf in a normal browser, as big as the launcher. */
async function shootWeb(name, theme, file, viewport) {
	const edge = await chromium.launch({ channel: "msedge", headless: false });
	const context = await edge.newContext({
		colorScheme: theme,
		deviceScaleFactor: SCALE,
		viewport,
	});
	// titan.tf keeps a visitor's theme in localStorage; the cookie is the launcher's.
	await context.addInitScript((wanted) => {
		localStorage.setItem("theme", wanted);
	}, theme);
	const page = await context.newPage();
	await page.goto(`https://titan.tf/${name.slice("site/".length)}`);
	await sleep(SITE_SETTLE_MS);
	const shows = await page.evaluate(() =>
		document.documentElement.classList.contains("light") ? "light" : "dark"
	);
	if (shows !== theme) {
		throw new Error(`titan.tf shows ${shows} instead of ${theme}`);
	}
	await page.screenshot({ path: `${OUT}/${file}-web.png` });
	if (await toList(page, name)) {
		await page.screenshot({ path: `${OUT}/${file}-rows-web.png` });
	}
	await edge.close();
	console.log(file, viewport);
}

/** One webview's picture; the size it has in the window stays. */
async function shoot(page, file, size) {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		...size,
		deviceScaleFactor: SCALE,
		mobile: false,
	});
	await sleep(1500);
	const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
	await writeFile(`${OUT}/${file}.png`, Buffer.from(data, "base64"));
	await cdp.send("Emulation.clearDeviceMetricsOverride");
	await cdp.detach();
	console.log(file, size);
}

const updateStatus = () =>
	main.evaluate(() => window.__TAURI_INTERNALS__.invoke("update_status"));

/** The update a player gets, from the prompt to the new version's window. */
async function update(from, to) {
	const before = await updateStatus();
	if (before.currentVersion !== from) {
		throw new Error(`runs ${before.currentVersion}, not ${from}`);
	}
	const ready = await until(
		"the downloaded update",
		async () => {
			const now = await updateStatus();
			return now.phase === "ready" && now;
		},
		UPDATE_MS
	);
	if (ready.version !== to) {
		throw new Error(`offers ${ready.version}, not ${to}`);
	}
	await sleep(SETTLE_MS);
	const size = { height: HEIGHT, width: WIDTH };
	await shoot(main, "update-1-ready", size);
	await main.getByRole("button", { name: "Restart to update" }).click();
	await until(
		`version ${to}`,
		async () => {
			browser = await chromium.connectOverCDP(PORT);
			main = find(isWindow);
			return main && (await updateStatus()).currentVersion === to;
		},
		UPDATE_MS
	);
	await sleep(SETTLE_MS);
	await shoot(main, "update-2-done", size);
	console.log(`::notice::the launcher updated itself from ${from} to ${to}`);
}

const [, , mode, onlyTheme] = process.argv;
if (mode === "update") {
	await update(process.env.UPDATE_FROM, process.env.UPDATE_TO);
	await browser.close();
	process.exit(0);
}
if (mode === "theme") {
	await show(onlyTheme, "home");
	await browser.close();
	process.exit(0);
}

const places = {};
for (const theme of ["dark", "light"]) {
	for (const name of PAGES) {
		const file = `${name.replaceAll(/[^a-z0-9]+/giu, "-")}-${theme}`;
		await show(theme, name);
		if (name.startsWith("site/")) {
			const site = await until(name, () => find(isSite));
			await sleep(SITE_SETTLE_MS);
			const size = await site.evaluate(() => ({
				height: innerHeight,
				width: innerWidth,
			}));
			const shown = await main.evaluate(() => ({
				height: innerHeight,
				width: innerWidth,
			}));
			places[file] = { site: size, window: shown };
			await shoot(site, `${file}-site`, size);
			await shoot(main, file, shown);
			if (await toList(site, name)) {
				await shoot(site, `${file}-rows-site`, size);
			}
			if (process.env.SHOT_WEB === "true") {
				await shootWeb(name, theme, file, shown);
			}
		} else {
			await shoot(main, file, { height: HEIGHT, width: WIDTH });
		}
	}
}
await writeFile(`${OUT}/places.json`, JSON.stringify(places, null, "\t"));
await browser.close();
