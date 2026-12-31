// Before an Android release is public (android.yml, #3077): installs the finished
// APK on an emulator and uses it.
//   1. signed out, on the live titan.tf: every tab, and the sign-in button up to
//      Steam's own login page
//   2. signed in as a demo player, on this run's copy of the site (stage.sh):
//      the whole sign-in, the main pages, and still signed in after a restart
// An emulator is not a phone. It leaves open: phones of other makers, mobile
// data, a real Steam account, and notifications, which this build cannot get.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
	APP,
	adb,
	alive,
	open,
	read,
	see,
	shell,
	shot,
	tap,
} from "./phone.mjs";

const [, , APK] = process.argv;
const STAGE = join(process.env.RUNNER_TEMP ?? "", "stage");
const CHROME = "com.android.chrome";
const PROXY = "127.0.0.1:8090";
const FLAG_FILE = "/data/local/tmp/chrome-command-line";
const VERSION = /versionName=(\S+)/u;
const SIGN_IN = /^Sign in with Steam$/u;
const CONTINUE = /^Continue$/u;
const ME_TAB = /^Me\b/u;
const PLAYER = /Pyrolysis/u;
/** On Steam's login form only: Chrome's own error page also names the address. */
const STEAM_FORM = /^sign in with account name$/iu;
/** Words of a page that failed (StateView and ErrorFallback of the app). */
const BROKEN =
	/^(?:Something went wrong|You're offline|You&apos;re offline|No longer here|Sign in required)/u;
/** Texts on a page with content; the bars alone have about seven. */
const FULL = 10;
const PAGE_SECONDS = 60;

const TABS = ["/", "/servers", "/market", "/forum"];
const PAGES = [
	...TABS,
	"/inventory",
	"/trades",
	"/market/mine",
	"/progress",
	"/events",
	"/giveaways",
	"/lottery",
	"/leaderboards",
	"/notifications",
	"/settings/notifications",
];

function done(line) {
	console.log(`ok  ${line}`);
	if (process.env.GITHUB_STEP_SUMMARY) {
		appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
	}
}

const wordsOf = (screen) => screen.map(({ label, text }) => text || label);

/** Opens a page and waits for its content; `false` with the reason in the log. */
async function page(path, name) {
	const until = Date.now() + PAGE_SECONDS * 1000;
	await open(path);
	let words = [];
	while (Date.now() < until) {
		await sleep(2500);
		words = wordsOf(await read());
		if (words.length >= FULL && !words.some((text) => BROKEN.test(text))) {
			// Pictures come after the words.
			await sleep(3000);
			break;
		}
	}
	await shot(name);
	await alive();
	const broken = words.find((text) => BROKEN.test(text));
	if (broken || words.length === 0) {
		console.error(`no  ${path}: ${words.join(" | ")}`);
		return false;
	}
	return true;
}

async function pages(paths, prefix, where) {
	const failed = [];
	for (const [index, path] of paths.entries()) {
		const file = path === "/" ? "home" : path.slice(1).replaceAll("/", "-");
		const number = String(index + 1).padStart(2, "0");
		if (!(await page(path, `${prefix}-${number}-${file}`))) {
			failed.push(path);
		}
	}
	if (failed.length > 0) {
		throw new Error(`${where}: these pages did not load: ${failed.join(", ")}`);
	}
	done(`${where}: ${paths.length} pages open: ${paths.join(" ")}`);
}

/** The app's own page of the player: no link leads there. */
async function me() {
	await open("/");
	await tap(ME_TAB);
}

async function install() {
	await adb(["install", "-r", APK]);
	const version = VERSION.exec(await shell(`dumpsys package ${APP}`))?.[1];
	const android = await shell("getprop ro.build.version.release");
	done(
		`${basename(APK)} installed: version ${version}, Android ${android.trim()}`
	);
	await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS || true`);
	await shell("logcat -c -b all");
	await open("/", { cold: true });
	await see(ME_TAB, 90);
	await alive();
	done("the app starts");
}

/** Chrome without its first-run pages, and with the run's certificate. */
async function readyChrome() {
	const key = execFileSync("bash", [
		"-c",
		'openssl x509 -in "$0" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64',
		join(STAGE, "host.pem"),
	]);
	const flags = `chrome --disable-fre --no-first-run --no-default-browser-check --ignore-certificate-errors-spki-list=${key.toString().trim()}`;
	await shell(`echo "${flags}" > ${FLAG_FILE}`);
	await shell(`am set-debug-app --persistent ${CHROME}`);
}

async function onLiveSite() {
	await pages(TABS, "live", "titan.tf, signed out");
	await me();
	await see(SIGN_IN);
	await shot("live-05-me");
	await tap(SIGN_IN);
	await see(STEAM_FORM, 120);
	await sleep(3000);
	await shot("live-06-steam-login");
	const screen = await read();
	if (!screen.some(({ app }) => app === CHROME)) {
		throw new Error("the sign-in button did not open the browser");
	}
	done("the sign-in button opens Steam's login page");
}

/** Shows the emulator this run's copy of the site instead of titan.tf. */
async function toCopy() {
	await shell(`am force-stop ${CHROME}`);
	await shell(`pm clear ${APP}`);
	await adb(["root"]);
	await sleep(3000);
	await adb(["wait-for-device"]);
	const name = execFileSync("openssl", [
		"x509",
		"-subject_hash_old",
		"-noout",
		"-in",
		join(STAGE, "ca.pem"),
	])
		.toString()
		.trim();
	await adb(["push", join(STAGE, "ca.pem"), `/data/local/tmp/${name}.0`]);
	const store = "/system/etc/security/cacerts";
	await shell(
		[
			"set -e",
			"mkdir -p /data/local/tmp/ca",
			`cp ${store}/* /data/local/tmp/ca/`,
			`cp /data/local/tmp/${name}.0 /data/local/tmp/ca/`,
			`mount -t tmpfs tmpfs ${store}`,
			`cp /data/local/tmp/ca/* ${store}/`,
			`chown root:root ${store}/*`,
			`chmod 755 ${store}`,
			`chmod 644 ${store}/*`,
			`chcon u:object_r:system_file:s0 ${store} ${store}/*`,
		].join("; ")
	);
	await adb(["reverse", "tcp:8090", "tcp:8090"]);
	await shell(`settings put global http_proxy ${PROXY}`);
	await shell(`pm grant ${APP} android.permission.POST_NOTIFICATIONS || true`);
}

async function onCopy() {
	await open("/", { cold: true });
	await see(ME_TAB, 90);
	await me();
	await tap(SIGN_IN);
	await see(CONTINUE, 90);
	await shot("demo-01-continue");
	await tap(CONTINUE);
	await see(PLAYER, 90);
	await sleep(3000);
	await shot("demo-02-signed-in");
	await alive();
	done("a demo player signs in, through Steam's steps and our Continue page");
	await pages(PAGES, "demo-page", "a copy of titan.tf, signed in");
	await open("/", { cold: true });
	await see(ME_TAB, 90);
	await me();
	await see(PLAYER);
	await shot("demo-03-after-restart");
	done("still signed in after the app was closed");
}

if (!APK) {
	console.error("usage: check.mjs <apk>");
	process.exit(64);
}
try {
	await install();
	await readyChrome();
	await onLiveSite();
	await toCopy();
	await onCopy();
} catch (error) {
	await shot("failed").catch(() => undefined);
	console.error(error);
	const log = await shell("logcat -d -v time *:W | tail -n 120").catch(
		() => ""
	);
	console.error(log);
	process.exitCode = 1;
}
