// Join and Play in the released Titan Launcher, up to Steam's hand-over
// (#1457): from the launcher's own buttons, from a titan.tf page inside it,
// after TF2 went away under a window that was let go, while TF2 is open, with
// Steam closed, and after a time without internet. Steam is a stand-in that
// writes down what it is asked (launcher-steam.cs); each address it gets is
// then asked for its name, so it is shown to lead to a live server. Last, Steam
// starts nothing and the player has to be told. Runs after
// launcher-shots.mjs in the open launcher, on a throwaway machine
// (.github/workflows/launcher-shots.yml).
import { execFileSync, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
// biome-ignore lint/correctness/noUndeclaredDependencies: the workflow installs playwright-core next to this script; the repo never does
import { chromium } from "playwright-core";

const OUT = process.env.SHOT_OUT ?? "shots";
const APP = process.env.LAUNCHER;
const ASKED = "C:/Steam/asked.log";
const STARTS = "C:/Steam/starts";
const LOGS = `${process.env.LOCALAPPDATA}/tf.titan.desktop/logs`;
const NOTE = "HKCU\\Software\\Valve\\Steam";
const CONNECT = /^-- steam:\/\/connect\/((?:\d+\.){3}\d+):(\d+)\/?$/u;
const PLAY = /^(?:-- steam:\/\/rungameid\/440\/?|-applaunch 440\b.*)$/u;
const JOIN_BUTTON = /^(?:Full: connect|Connect) to /u;
const LINE = /\r?\n/u;
/** What the launcher writes about a join. */
const OWN_LINE = /(?:join|play) #|#\d+: |opening /u;
const WAIT_MS = 60_000;
/** The launcher tells the player after 60 s. */
const TOLD_MS = 90_000;

/** What was wrong without stopping the test: it fails at the end. */
const faults = [];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, read, wait = WAIT_MS) {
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
	throw new Error(`${what}: ${last ?? "timeout"}`);
}

const lines = (file) =>
	existsSync(file)
		? readFileSync(file, "utf8").split(LINE).filter(Boolean)
		: [];
const asked = () => lines(ASKED);
const log = () =>
	readdirSync(LOGS)
		.filter((name) => name.endsWith(".log"))
		.flatMap((name) => lines(`${LOGS}/${name}`));
const powershell = (command) =>
	execFileSync("powershell", ["-NoProfile", "-Command", command], {
		encoding: "utf8",
	});

/** Steam's note that TF2 is closed, also after a crash. */
function tf2Gone() {
	for (const [key, value] of [
		[NOTE, "RunningAppID"],
		[`${NOTE}\\Apps\\440`, "Running"],
	]) {
		execFileSync("reg", [
			...["add", key, "/v", value, "/t", "REG_DWORD"],
			...["/d", "0", "/f"],
		]);
	}
}

/** The name and map a game server gives to anyone who asks (A2S_INFO). */
function serverInfo(ip, port) {
	const question = Buffer.from(
		"\xFF\xFF\xFF\xFFTSource Engine Query\0",
		"latin1"
	);
	return new Promise((done, fail) => {
		const socket = createSocket("udp4");
		const ask = (more = Buffer.alloc(0)) =>
			socket.send(Buffer.concat([question, more]), port, ip);
		const timer = setTimeout(() => {
			socket.close();
			fail(new Error(`${ip}:${port} does not answer`));
		}, 5000);
		socket.on("message", (answer) => {
			if (answer[4] === 0x41) {
				ask(answer.subarray(5, 9));
				return;
			}
			clearTimeout(timer);
			socket.close();
			const [name, map] = answer.subarray(6).toString("utf8").split("\0");
			done(`${name}, map ${map}`);
		});
		ask();
	});
}

let browser;
/** The launcher's window; a rebuilt one has a new page. */
async function launcherWindow() {
	return await until("the launcher's window", async () => {
		await browser?.close().catch(() => undefined);
		browser = await chromium.connectOverCDP("http://127.0.0.1:9222");
		return browser
			.contexts()
			.flatMap((context) => context.pages())
			.find((page) => new URL(page.url()).hostname === "tauri.localhost");
	});
}
/** Opens the launcher the way its shortcut does. */
async function reopen() {
	spawn(APP, { detached: true, stdio: "ignore" }).unref();
	const page = await launcherWindow();
	await page.evaluate(() => {
		location.hash = "home";
	});
	await sleep(2000);
	const size = () => page.evaluate(() => [innerWidth, innerHeight]);
	const [width, height] = await size();
	console.log(`the window is back: ${width} x ${height}`);
	if (width < 900 || height < 600) {
		faults.push(`the window came back at ${width} x ${height}`);
		powershell(
			`Add-Type -Name M -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h, int x, int y, int w, int t, bool r);'; Get-Process titan-desktop | Where-Object MainWindowHandle -ne 0 | ForEach-Object { [N.M]::MoveWindow($_.MainWindowHandle, 100, 100, 1180, 760, $true) }`
		);
		await until("the window has no size", async () => (await size())[0] >= 900);
	}
	return page;
}

const hero = (page) => page.getByRole("region", { name: "Play" });
const pressPlay = (page) =>
	hero(page)
		.getByRole("button", { exact: true, name: "Play" })
		.click({ timeout: WAIT_MS });
/** From the middle of the window: at its top edge the caption is over the page. */
async function pressConnect(page) {
	const button = page.getByRole("button", { name: JOIN_BUTTON }).first();
	await button.waitFor({ state: "visible", timeout: WAIT_MS });
	await sleep(2000);
	await button.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await button.click({ timeout: 15_000 });
}

/** Steam's note that it is closed: no process number. */
const steamGone = () =>
	execFileSync("reg", [
		...["add", `${NOTE}\\ActiveProcess`, "/v", "pid", "/t", "REG_DWORD"],
		...["/d", "0", "/f"],
	]);

/** Presses, then expects one new request at Steam, and `says` in the log. */
async function reaches(what, wanted, press, says = "TF2 started after") {
	const had = asked().length;
	const logged = log().length;
	try {
		await press();
	} catch (error) {
		await writeFile(`${OUT}/join-failed.png`, await main.screenshot());
		throw error;
	}
	const request = await until(
		`${what} did not reach Steam`,
		() => asked()[had]
	);
	const match = wanted.exec(request);
	if (!match) {
		throw new Error(`${what} asked Steam for: ${request}`);
	}
	const server = match[1]
		? `, a live server: ${await until("the server", () => serverInfo(match[1], Number(match[2])))}`
		: "";
	const news = await until(
		`${what}: no "${says}" in the launcher's log`,
		() => {
			const fresh = log().slice(logged);
			return fresh.some((line) => line.includes(says)) && fresh;
		}
	);
	console.log(`::notice::${what}: Steam got "${request}"${server}`);
	console.log(news.filter((line) => OWN_LINE.test(line)).join("\n"));
}

const firewall = (on) =>
	powershell(
		on
			? `$view = (Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Select-Object -First 1).ExecutablePath; foreach ($p in '${APP}', $view) { New-NetFirewallRule -DisplayName titan-join-cut -Direction Outbound -Program $p -Action Block | Out-Null }; Set-NetFirewallProfile -All -Enabled True`
			: "Remove-NetFirewallRule -DisplayName titan-join-cut"
	);

tf2Gone();
let main = await launcherWindow();
await main.evaluate(() => {
	location.hash = "home";
});
await reaches("Play on Home", PLAY, () => pressPlay(main));

// TF2 runs: the window goes to the tray and is let go. Then TF2 crashes.
const goes = log().filter((line) => line.includes("window let go")).length;
powershell(
	`Add-Type -Name W -Namespace N -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindowAsync(System.IntPtr h, int n);'; Get-Process titan-desktop | Where-Object MainWindowHandle -ne 0 | ForEach-Object { [N.W]::ShowWindowAsync($_.MainWindowHandle, 6) }`
);
await until(
	"the window was not let go",
	() => log().filter((line) => line.includes("window let go")).length > goes
);
tf2Gone();
main = await reopen();
await reaches("Connect on Home, window rebuilt after a crash", CONNECT, () =>
	pressConnect(main)
);
tf2Gone();
main = await reopen();
await reaches("Play again, after a second crash", PLAY, () => pressPlay(main));

// TF2 is open now: the server goes to that TF2, nothing starts twice.
main = await reopen();
await reaches(
	"Connect while TF2 is open",
	CONNECT,
	() => pressConnect(main),
	"; TF2 is open"
);
// The stand-in notes "TF2 runs" 3 s after each request, also after this one.
await sleep(4000);

// Steam is closed: the link opens it (the stand-in then notes its process
// number again), and TF2 comes up on the server.
tf2Gone();
steamGone();
main = await reopen();
await reaches("Connect with Steam closed", CONNECT, () => pressConnect(main));

tf2Gone();
main = await reopen();
await main.evaluate(() => {
	location.hash = "site/servers";
});
const site = await until("the Play page of titan.tf", () =>
	browser
		.contexts()
		.flatMap((context) => context.pages())
		.find((page) => new URL(page.url()).hostname === "titan.tf")
);
await reaches("Join on titan.tf's page in the launcher", CONNECT, () =>
	site
		.locator('a[href*="/api/servers/join"], a[href^="steam://connect/"]')
		.first()
		// The launcher takes the link over, so no page follows to wait for.
		.click({ noWaitAfter: true, timeout: 20_000 })
		.catch((error) => {
			if (!String(error).includes("click action done")) {
				throw error;
			}
		})
);

tf2Gone();
main = await reopen();
firewall(true);
await sleep(45_000);
await writeFile(`${OUT}/join-offline.png`, await main.screenshot());
firewall(false);
await reaches("Connect, right after the internet came back", CONNECT, () =>
	pressConnect(main)
);

// Steam gets the request but no TF2 comes.
tf2Gone();
main = await reopen();
rmSync(STARTS);
await pressPlay(main);
await main
	.getByText("TF2 hasn't started yet.")
	.waitFor({ state: "visible", timeout: TOLD_MS });
await writeFile(`${OUT}/join-not-started.png`, await main.screenshot());
console.log("::notice::TF2 never started: the player is told");
await browser.close();
for (const fault of faults) {
	console.log(`::error::${fault}`);
}
process.exitCode = faults.length > 0 ? 1 : 0;
