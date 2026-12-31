// What the proof scripts of the released Titan Launcher share: its open
// window, its commands, and pictures at twice the size. Runs next to them on
// a throwaway machine (.github/workflows/launcher-shots.yml).
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

const OUT = process.env.SHOT_OUT ?? "shots";
const SETTLE_MS = 5000;
const SIZE = { height: 860, width: 1180 };

export const WAIT_MS = 120_000;

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Notes what was checked in the run's summary, or stops. */
export const expect = (holds, what) => {
	if (!holds) {
		throw new Error(`not so: ${what}`);
	}
	console.log(`::notice::${what}`);
};

const connect = () => chromium.connectOverCDP("http://127.0.0.1:9222");
const windowOf = (launcher) =>
	launcher
		.contexts()
		.flatMap((context) => context.pages())
		.find((page) => new URL(page.url()).hostname === "tauri.localhost");

export let browser = await connect();
export let main = windowOf(browser);

/**
 * The launcher gives its window back when TF2 starts behind another program:
 * waits for that and opens the launcher again, as its shortcut does. A window
 * that is in front stays, and is used as it is.
 */
export async function reopenedIfGone(app, within) {
	const end = Date.now() + within;
	while (!main.isClosed()) {
		if (Date.now() > end) {
			return false;
		}
		await sleep(500);
	}
	await browser.close().catch(() => undefined);
	spawn(app, { detached: true, stdio: "ignore" }).unref();
	const last = Date.now() + WAIT_MS;
	while (Date.now() < last) {
		await sleep(1000);
		const next = await connect().catch(() => undefined);
		const page = next && windowOf(next);
		if (page) {
			browser = next;
			main = page;
			await sleep(SETTLE_MS);
			return true;
		}
		await next?.close().catch(() => undefined);
	}
	throw new Error("the launcher's window did not come back");
}

export const invoke = (command, args) =>
	main.evaluate(
		([name, input]) => window.__TAURI_INTERNALS__.invoke(name, input),
		[command, args]
	);

/** A button of the page itself, by its whole name. */
export const button = (name) =>
	main.getByRole("main").getByRole("button", { exact: true, name });

/** Loads the window anew on a page. */
export async function open(hash, theme, lite = false) {
	await invoke("update_settings", { patch: { appearance: theme } });
	await main.evaluate(
		([next, appearance, low]) => {
			localStorage.setItem("theme", appearance);
			localStorage.setItem("seasonal-effects", "off");
			localStorage.setItem("low-performance", low ? "on" : "off");
			location.hash = next;
			setTimeout(() => location.reload(), 50);
		},
		[hash, theme, lite]
	);
	await sleep(SETTLE_MS);
}

export async function shoot(file) {
	const cdp = await main.context().newCDPSession(main);
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		...SIZE,
		deviceScaleFactor: 2,
		mobile: false,
	});
	await sleep(1500);
	const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
	await writeFile(`${OUT}/${file}.png`, Buffer.from(data, "base64"));
	await cdp.send("Emulation.clearDeviceMetricsOverride");
	await cdp.detach();
}

/** A page in both themes; ends in the dark one. */
export async function both(hash, name, ready) {
	for (const theme of ["light", "dark"]) {
		await open(hash, theme);
		await ready().waitFor({ timeout: WAIT_MS });
		await shoot(`${name}-${theme}`);
	}
}

/** Runs a proof; when it stops, the window as it was then is kept too. */
export async function prove(name, steps) {
	try {
		await steps();
	} catch (error) {
		await shoot(`${name}-stopped`).catch(() => undefined);
		throw error;
	}
	await browser.close();
}
