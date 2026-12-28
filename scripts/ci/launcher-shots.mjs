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
// `launcher-shots.mjs cut` waits until that download has failed and shoots what
// the player reads. `launcher-shots.mjs player` shoots a made-up signed-in
// player (launcher-player.mjs) wearing a hat, and with a class portrait.
// `customise` arranges the sidebar with the mouse (launcher-customise.mjs).
// `cards` opens the player card in the Feed and in the chat (launcher-cards.mjs).
// `offline` shoots every page while the firewall cuts the launcher off, and
// `online` waits until it has found titan.tf again by itself.
import { writeFile } from "node:fs/promises";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

import { cards } from "./launcher-cards.mjs";
import { customise } from "./launcher-customise.mjs";
import { goalCard } from "./launcher-goal.mjs";
import {
	answerInWindow,
	answersOf,
	GAMES,
	LOOK_NAMES,
	withGame,
	withMapChange,
} from "./launcher-player.mjs";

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

const ACCOUNT_BUTTON = /^Account menu for /u;
/** The launcher tries again a minute after a failed download. */
const AGAIN_MS = 240_000;

/**
 * The download breaks off once (launcher-cut-proxy.mjs): the launcher says so,
 * and gets the update by itself a little later.
 */
async function cutUpdate(from) {
	const failed = await until(
		"the failed update",
		async () => {
			const now = await updateStatus();
			return now.phase === "error" && now;
		},
		UPDATE_MS
	);
	console.log(`::notice::${from} at ${new Date().toISOString()}`, failed);
	await show("dark", "settings");
	await shoot(main, "update-failed", { height: HEIGHT, width: WIDTH });
	const start = Date.now();
	await until(
		"the update after the cut",
		async () => (await updateStatus()).phase === "ready",
		AGAIN_MS
	);
	console.log(`::notice::It came by itself ${Date.now() - start} ms later`);
}

/** How wide the hat is next to the picture it sits on, for the log. */
const hats = () =>
	main.evaluate(() =>
		[...document.querySelectorAll(".flair-avatar")].map((picture) => {
			const hat = picture.querySelector(".flair-hat");
			const share = hat
				? hat.getBoundingClientRect().width /
					picture.getBoundingClientRect().width
				: 0;
			return Number(share.toFixed(2));
		})
	);

/** Chat's welcome, the first time. */
async function startChat() {
	const start = main.getByRole("button", { name: "Start chatting" });
	if (await start.isVisible()) {
		await start.click();
		await sleep(SETTLE_MS);
	}
}

/** One look of the test player, where the launcher shows its picture. */
async function player(look, theme) {
	// The scripts of the looks before stay in front; the last one answers first.
	await main.addInitScript(answerInWindow, answersOf(look));
	const size = { height: HEIGHT, width: WIDTH };
	const take = async (place) => {
		console.log(look, theme, place, await hats());
		await shoot(main, `player-${look}-${place}-${theme}`, size);
	};
	await show(theme, "home");
	await take("home");
	await goalCard(main, `player-${look}-${theme}`, { shoot, size });
	await main.getByRole("button", { name: ACCOUNT_BUTTON }).click();
	await sleep(1500);
	await take("menu");
	await show(theme, "account");
	await take("account");
	await show(theme, "chat");
	await startChat();
	await take("chat");
}

/** The live server whose map changed last, once that map has a picture. */
async function newestMap() {
	const { servers } = await (
		await fetch("https://titan.tf/api/servers")
	).json();
	const [server] = servers
		.filter(({ live, state }) => live && state.mapCover && state.mapSince)
		.sort((a, b) => b.state.mapSince.localeCompare(a.state.mapSince));
	if (!server) {
		throw new Error("no live server with a map picture");
	}
	return server;
}

/** A real map change in that server's chat, and its line in Global (#802). */
async function mapChange(theme) {
	const server = await newestMap();
	const { map, mapName, mapSince } = server.state;
	console.log(`::notice::${server.address} plays ${map} since ${mapSince}`);
	// The chat says the map's name, not its file.
	const shown = mapName || map;
	const answers = withMapChange(answersOf(LOOK_NAMES[0]), server);
	await main.addInitScript(answerInWindow, answers);
	await show(theme, "chat");
	const channels = main.getByRole("list", { name: "Channels" });
	const sizes = { narrow: 760, wide: WIDTH };
	const places = { global: "map-change-line", server: "map-change" };
	for (const [index, [place, slot]] of Object.entries(places).entries()) {
		await channels.getByRole("button").nth(index).click();
		await sleep(SETTLE_MS);
		const text = await main.locator(`[data-slot="${slot}"]`).innerText();
		if (!text.includes(shown)) {
			throw new Error(`the ${place} chat shows "${text}", not ${shown}`);
		}
		for (const [width, pixels] of Object.entries(sizes)) {
			const size = { height: HEIGHT, width: pixels };
			await shoot(main, `map-change-${place}-${width}-${theme}`, size);
		}
	}
}

const GAME_WORDS = {
	menu: "In TF2's menus",
	server: "Playing on",
	unknown: "TF2 is open. Steam doesn't show",
};

/** The account card's line about where TF2 is (#1319). */
async function gameLines(theme) {
	for (const [place, game] of Object.entries(GAMES)) {
		const answers = withGame(answersOf(LOOK_NAMES[0]), game);
		await main.addInitScript(answerInWindow, answers);
		await show(theme, "home");
		const line = main.locator("p", { hasText: GAME_WORDS[place] }).first();
		await line.waitFor({ timeout: START_MS });
		await line.evaluate((words) =>
			words.scrollIntoView({ behavior: "instant", block: "center" })
		);
		console.log(`::notice::${place}: ${await line.innerText()}`);
		const size = { height: HEIGHT, width: WIDTH };
		await shoot(main, `playing-on-${place}-${theme}`, size);
	}
}

const FILTER_ON = /^Filter posts: \d+ on$/u;

/** The feed's filter, open with one group switched off, then reset (#1707). */
async function feedFilter(theme) {
	const button = (name) => main.getByRole("button", { exact: true, name });
	await button("Filter posts").click({ timeout: START_MS });
	const menu = main.getByRole("dialog");
	await menu.getByRole("switch").first().click({ timeout: START_MS });
	const counted = main.getByRole("button", { name: FILTER_ON });
	await counted.waitFor({ timeout: START_MS });
	const size = { height: HEIGHT, width: WIDTH };
	await shoot(main, `feed-filter-${theme}`, size);
	await menu.getByRole("button", { name: "Reset" }).click();
	await button("Filter posts").waitFor({ timeout: START_MS });
}

/** The window's own size: a hover card stays open while its picture is taken. */
const windowSize = () =>
	main.evaluate(() => ({ height: innerHeight, width: innerWidth }));

/** The banner's words (apps/desktop/src/lib/connection.ts). */
const LOST = ["You're offline.", "Can't reach titan.tf right now."];
const seesOffline = () =>
	main.evaluate(
		(words) => words.some((word) => document.body.innerText.includes(word)),
		LOST
	);

/** Every page of SHOT_PAGES while nothing gets out. */
async function offline() {
	const size = { height: HEIGHT, width: WIDTH };
	for (const theme of ["dark", "light"]) {
		for (const name of PAGES) {
			await show(theme, name);
			// A server that never answers: each page gives up on it by itself.
			await sleep(SITE_SETTLE_MS);
			const file = `offline-${name.split("/").join("-")}-${theme}`;
			const text = await main.evaluate(() => document.body.innerText);
			console.log(file, text.split("\n").join(" ").slice(0, 600));
			await shoot(main, file, size);
		}
	}
	await show("dark", "home");
	await until("the offline banner", seesOffline, UPDATE_MS);
}

/** The window is left alone: it must come back without a reload. */
async function online() {
	const start = Date.now();
	await until("the connection", async () => !(await seesOffline()), UPDATE_MS);
	const seconds = Math.round((Date.now() - start) / 1000);
	console.log(`::notice::back online by itself after ${seconds} s`);
	await sleep(SETTLE_MS);
	await shoot(main, "offline-then-back", { height: HEIGHT, width: WIDTH });
}

const [, , mode, onlyTheme] = process.argv;
if (mode === "offline" || mode === "online") {
	await (mode === "offline" ? offline() : online());
	await browser.close();
	process.exit(0);
}
if (mode === "cut") {
	await cutUpdate(process.env.UPDATE_FROM);
	await browser.close();
	process.exit(0);
}
if (mode === "player") {
	for (const look of LOOK_NAMES) {
		for (const theme of ["dark", "light"]) {
			await player(look, theme);
		}
	}
	for (const theme of ["dark", "light"]) {
		await mapChange(theme);
		await gameLines(theme);
	}
	await browser.close();
	process.exit(0);
}
if (mode === "cards") {
	const size = await windowSize();
	const take = (file) => shoot(main, file, size);
	await cards(main, { show, startChat, take });
	await browser.close();
	process.exit(0);
}
if (mode === "customise") {
	for (const theme of ["dark", "light"]) {
		await show(theme, "settings");
		// A drag goes on while its picture is taken.
		const size = await windowSize();
		await customise(main, {
			again: () => show(theme, "settings"),
			take: (step) => shoot(main, `customise-${theme}-${step}`, size),
			until,
		});
	}
	await browser.close();
	process.exit(0);
}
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
			if (name === "feed") {
				await feedFilter(theme);
			}
		}
	}
}
await writeFile(`${OUT}/places.json`, JSON.stringify(places, null, "\t"));
await browser.close();
