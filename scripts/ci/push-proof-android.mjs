// The phone half of push-proof.yml (#1532): Chrome on an Android emulator with
// Google Play. The site's tab is closed, with Chrome in the background and with
// Chrome ended by Android; the notification comes through Google's push service
// into Android's own shade, and a tap on it opens the thread. `adb` does every
// tap, as a finger would.
import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import {
	browser,
	exactlyOne,
	opened,
	prove,
	proven,
	reply,
	SITE,
	startThread,
	TITLE,
	turnOn,
	until,
} from "./push-proof-cdp.mjs";

const { SHOT_OUT } = process.env;
const CHROME = "com.android.chrome";
const PORT = 9222;
const FLAGS =
	"chrome --disable-fre --no-first-run --no-default-browser-check --enable-remote-debugging --remote-allow-origins=*";
const FLAG_FILE = "/data/local/tmp/chrome-command-line";
const SCREEN_FILE = "/sdcard/proof.xml";
const MAX_BYTES = 64 * 1024 * 1024;
const NODE = /<node [^>]*>/gu;
const BOUNDS = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/u;
const VERSION = /versionName=(\S+)/u;
const RECORD_KEY = /\bkey=(\S+)/u;
/** What Android writes when an app may, or may not, come to the front. */
const FRONT =
	/START u0|Background activity|BAL_|Displayed|ANR in|am_kill|Killing/u;
const LOG_LINES = 40;
/** Each way a player leaves Chrome, twice: one pass can be luck. */
const WAYS = ["left", "ended", "left", "ended"];

const execute = promisify(execFile);
async function adb(args, encoding = "utf8") {
	const { stdout } = await execute("adb", args, {
		encoding,
		maxBuffer: MAX_BYTES,
		timeout: 60_000,
	});
	return stdout;
}
const shell = (command) => adb(["shell", command]);

const shot = async (name) =>
	writeFileSync(
		join(SHOT_OUT, `${name}.png`),
		await adb(["exec-out", "screencap", "-p"], "buffer")
	);

/** Taps the middle of what has these words; false when nothing has. */
async function tap(words) {
	await shell(`uiautomator dump ${SCREEN_FILE}`);
	const screen = await shell(`cat ${SCREEN_FILE}`);
	const node = (screen.match(NODE) ?? []).find((text) =>
		text.includes(`text="${words}"`)
	);
	const place = BOUNDS.exec(node ?? "");
	if (!place) {
		return false;
	}
	const [left, top, right, bottom] = place.slice(1).map(Number);
	await shell(`input tap ${(left + right) / 2} ${(top + bottom) / 2}`);
	return true;
}

/** Notifications of Chrome with the reply's title that Android shows now. */
async function shown() {
	const dump = await shell("dumpsys notification --noredact");
	const records = dump
		.split("NotificationRecord(")
		.filter(
			(text) => text.includes(`pkg=${CHROME}`) && text.includes(`(${TITLE})`)
		);
	return new Set(records.map((text) => RECORD_KEY.exec(text)?.[1] ?? text))
		.size;
}

const processId = async () => (await shell(`pidof ${CHROME} || true`)).trim();
const toFront = (more = "") =>
	shell(
		`am start -n ${CHROME}/com.google.android.apps.chrome.Main ${more}`.trim()
	);

async function startChrome() {
	const version = VERSION.exec(await shell(`dumpsys package ${CHROME}`));
	if (!version) {
		throw new Error("this Android has no Chrome");
	}
	proven(`Android: Chrome ${version[1]} on an emulator, not a real phone`);
	await shell(`echo "${FLAGS}" > ${FLAG_FILE}`);
	await shell(`am set-debug-app --persistent ${CHROME}`);
	// The site is on the runner; localhost counts as a secure address.
	await adb(["reverse", "tcp:3101", "tcp:3101"]);
	await shell(`pm grant ${CHROME} android.permission.POST_NOTIFICATIONS`);
	await toFront("-a android.intent.action.VIEW -d data:,");
	await adb(["forward", `tcp:${PORT}`, "localabstract:chrome_devtools_remote"]);
	const chrome = browser(PORT);
	await until("Chrome", async () => (await chrome.pages()).length > 0, 180);
	return chrome;
}

/**
 * The home button; "ended" is also Android ending Chrome as it does when it
 * needs the memory. Says how Chrome really was, for the lines after it.
 */
async function leaveChrome(way) {
	await shell("input keyevent KEYCODE_HOME");
	await sleep(10_000);
	const before = await processId();
	if (way === "ended") {
		await shell(`am kill ${CHROME}`);
		await sleep(3000);
	}
	const after = await processId();
	if (after === "") {
		return "Chrome not running";
	}
	return after === before
		? "Chrome in the background"
		: "Chrome started again by Android, without a window";
}

/** Android's own words on what came to the front since the tap. */
async function sayWhy() {
	const log = await shell("logcat -d -v time -b main,system,events");
	const lines = log.split("\n").filter((line) => FRONT.test(line));
	console.log(lines.slice(-LOG_LINES).join("\n"));
	console.log(
		await shell("dumpsys activity activities | grep -i resumed || true")
	);
}

/** Closes the thread, so that only a tap can open it the next time. */
async function closeSite(chrome) {
	await toFront();
	const tabs = await until("Chrome's tabs", () => chrome.pages(), 90);
	for (const tab of tabs.filter(({ url }) => url.startsWith(SITE))) {
		await chrome.close(tab);
	}
}

/** One reply, one notification, one tap. */
async function tapOpens(chrome, thread, way, name) {
	const how = await leaveChrome(way);
	await reply(thread, `Answer while the tab is closed (${name}).`);
	await exactlyOne(`Android's notification, ${how}`, shown, 180);
	await shell("cmd statusbar expand-notifications");
	await sleep(3000);
	await shot(`${name}-notification`);
	proven(`Android, tab closed, ${how}: one notification`);
	await shell("logcat -c");
	await until("the notification in the shade", () => tap(TITLE));
	try {
		await opened(chrome, thread.page);
	} catch (error) {
		await shot(`${name}-failed`);
		await sayWhy();
		throw new Error(`${how}: ${error.message}`, { cause: error });
	}
	await sleep(6000);
	await shot(`${name}-tapped`);
	proven(`Android, tab closed, ${how}: a tap on it opened the thread`);
}

await prove(async () => {
	mkdirSync(SHOT_OUT, { recursive: true });
	const failed = [];
	try {
		const chrome = await startChrome();
		const thread = await startThread();
		await turnOn(chrome, {
			// Chrome's own question; it is not asked a second time.
			allow: () =>
				until("Chrome's question", () => tap("Allow"), 20).catch(
					() => undefined
				),
			look: () => shot("android-1-turned-on"),
		});
		for (const [index, way] of WAYS.entries()) {
			try {
				await tapOpens(chrome, thread, way, `android-${index + 2}-${way}`);
			} catch (error) {
				console.log(`no  ${error.message}`);
				failed.push(error.message);
			}
			await closeSite(chrome);
		}
	} catch (error) {
		await shot("android-failed").catch(() => undefined);
		throw error;
	}
	if (failed.length > 0) {
		throw new Error(failed.join("; "));
	}
});
