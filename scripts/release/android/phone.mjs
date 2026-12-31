// The emulator's hands and eyes for check.mjs (#3077): `adb` does every tap, as
// a finger would, and reads the screen as a screen reader does.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

export const APP = "tf.titan.hype";
const { SHOT_OUT = "shots" } = process.env;
const SCREEN_FILE = "/sdcard/screen.xml";
const MAX_BYTES = 64 * 1024 * 1024;
const NODE = /<node [^>]*>/gu;
const BOUNDS = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/u;
// Words with a quotation mark in them stand between single ones.
const TEXT = / text=(?:"([^"]*)"|'([^']*)')/u;
const LABEL = / content-desc=(?:"([^"]*)"|'([^']*)')/u;
const PACKAGE = / package="([^"]*)"/u;
const READ_TRIES = 6;
const quoted = (found) => found?.[1] ?? found?.[2] ?? "";

const execute = promisify(execFile);
export async function adb(args, encoding = "utf8") {
	const { stdout } = await execute("adb", args, {
		encoding,
		maxBuffer: MAX_BYTES,
		timeout: 180_000,
	});
	return stdout;
}
export const shell = (command) => adb(["shell", command]);

export async function shot(name) {
	mkdirSync(SHOT_OUT, { recursive: true });
	writeFileSync(
		join(SHOT_OUT, `${name}.png`),
		await adb(["exec-out", "screencap", "-p"], "buffer")
	);
}

/** Everything with words on the screen: its text, its label and its place. */
export async function read() {
	for (let left = READ_TRIES; left > 0; left -= 1) {
		// It gives up while something on the screen moves.
		const said = await shell(
			`rm -f ${SCREEN_FILE}; uiautomator dump ${SCREEN_FILE} 2>&1; cat ${SCREEN_FILE} 2>/dev/null || true`
		);
		const nodes = said.match(NODE);
		if (nodes) {
			return nodes
				.map((node) => ({
					app: PACKAGE.exec(node)?.[1] ?? "",
					label: quoted(LABEL.exec(node)),
					place: BOUNDS.exec(node)?.slice(1).map(Number) ?? [0, 0, 0, 0],
					text: quoted(TEXT.exec(node)),
				}))
				.filter(({ label, text }) => label || text);
		}
		await sleep(2000);
	}
	return [];
}

const has = (pattern) => (node) =>
	pattern.test(node.text) || pattern.test(node.label);

/** Waits until words are on the screen; gives everything on it. */
export async function see(pattern, seconds = 60) {
	const until = Date.now() + seconds * 1000;
	let screen = [];
	while (Date.now() < until) {
		screen = await read();
		if (screen.some(has(pattern))) {
			return screen;
		}
		await sleep(1500);
	}
	const words = screen.map(({ label, text }) => text || label).join(" | ");
	throw new Error(`${pattern} did not show. On the screen: ${words}`);
}

/** Taps the middle of what has these words, once it shows. */
export async function tap(pattern, seconds = 60) {
	const screen = await see(pattern, seconds);
	const [left, top, right, bottom] = screen.findLast(has(pattern)).place;
	await shell(`input tap ${(left + right) / 2} ${(top + bottom) / 2}`);
}

/** Opens the app on a page; `cold` ends it first. */
export async function open(path, { cold = false } = {}) {
	if (cold) {
		await shell(`am force-stop ${APP}`);
		await sleep(1500);
	}
	const target =
		path === "/"
			? "-a android.intent.action.MAIN -c android.intent.category.LAUNCHER"
			: `-a android.intent.action.VIEW -d hype:/${path}`;
	const said = await shell(`am start -W ${target} -n ${APP}/.MainActivity`);
	if (!said.includes("Status: ok")) {
		throw new Error(`the app did not open on ${path}: ${said.trim()}`);
	}
}

/** Fails when the app ended or crashed since the last `logcat -c`. */
export async function alive() {
	const crash = await shell("logcat -d -b crash");
	if (crash.includes(APP)) {
		throw new Error(`the app crashed:\n${crash.slice(0, 4000)}`);
	}
	if (!(await shell(`pidof ${APP} || true`)).trim()) {
		throw new Error("the app is not running");
	}
}
