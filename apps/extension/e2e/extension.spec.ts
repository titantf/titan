// Runtime checks of the extension: built with `wxt build --mode development`
// against a local stub of the site API (a production build refuses http),
// loaded unpacked into Chromium.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

import {
	type BrowserContext,
	chromium,
	expect,
	type Page,
	test,
	type Worker,
} from "@playwright/test";

/** The few `chrome.*` calls evaluated in the extension's contexts. */
declare const chrome: {
	action: { getBadgeText: (details: object) => Promise<string> };
	alarms: {
		get: (
			name: string
		) => Promise<
			{ periodInMinutes?: number; scheduledTime: number } | undefined
		>;
	};
	runtime: { sendMessage: (message: unknown) => Promise<unknown> };
};

const APP_DIR = fileURLToPath(new URL("..", import.meta.url));
const OUT_DIR = `${APP_DIR}/.output/chrome-mv3-dev`;

const executablePath =
	process.env.E2E_CHROMIUM ??
	(existsSync("/opt/pw-browsers/chromium")
		? "/opt/pw-browsers/chromium"
		: undefined);

const VIEWER = {
	balances: { credits: 12_345, gems: 7, luckycoins: 1, tickets: 3, tokens: 2 },
	level: 12,
	plus: false,
	profile: null,
	unreadNotifications: 3,
	user: { image: null, name: "Pyrolysis", steamId: "76561198000000006" },
};

const SERVER = {
	address: "mvm.example:27015",
	alias: "MvM",
	connectUrl: "steam://connect/192.0.2.1:27015",
	live: true,
	region: "EU",
	serverId: "s1",
	state: {
		hostname: "Stub MvM",
		locked: false,
		map: "mvm_x",
		mapName: "X",
		players: 4,
		slots: 10,
	},
};

/** The same name as SERVER, as titan.tf has: one asks for a password, and one
 * changes its map and reports no seats for a moment (#5788). */
const LOCKED = {
	...SERVER,
	region: "Asia",
	serverId: "s2",
	state: { ...SERVER.state, locked: true, players: 2 },
};
const NO_SEATS = {
	...SERVER,
	region: "US",
	serverId: "s3",
	state: { ...SERVER.state, players: 0, slots: 0 },
};

/** Stub of the site API; `signedIn` flips what the session cookie would do. */
const site: {
	requests: string[];
	serversDown: boolean;
	signedIn: boolean;
} = {
	requests: [],
	serversDown: false,
	signedIn: false,
};
let server: Server;
let context: BrowserContext;
let worker: Worker;
let extensionId: string;

function json(
	res: import("node:http").ServerResponse,
	status: number,
	body: unknown
) {
	res.writeHead(status, { "content-type": "application/json" });
	res.end(JSON.stringify(body));
}

test.beforeAll(async () => {
	server = createServer((req, res) => {
		const path = new URL(req.url ?? "/", "http://stub").pathname;
		site.requests.push(path);
		switch (path) {
			case "/api/servers/playercount":
				return json(res, 200, { ingame: 5, servers: 3, total: 9, web: 4 });
			case "/api/servers":
				return site.serversDown
					? json(res, 502, "Bad gateway")
					: json(res, 200, { servers: [SERVER, LOCKED, NO_SEATS] });
			case "/api/client-versions":
				return json(res, 200, { minimum: { extension: "0.0.1" } });
			case "/api/core/viewer":
				return json(res, 200, site.signedIn ? VIEWER : null);
			case "/api/core/notifications/summary":
				return site.signedIn
					? json(res, 200, { unread: 3 })
					: json(res, 401, {
							error: { code: "UNAUTHORIZED", message: "Sign in" },
						});
			default:
				return json(res, 404, { error: { code: "NOT_FOUND", message: path } });
		}
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;

	execFileSync("bun", ["x", "wxt", "build", "--mode", "development"], {
		cwd: APP_DIR,
		env: { ...process.env, WXT_PUBLIC_SITE_URL: `http://127.0.0.1:${port}` },
		stdio: "inherit",
	});

	context = await chromium.launchPersistentContext("", {
		args: [
			`--disable-extensions-except=${OUT_DIR}`,
			`--load-extension=${OUT_DIR}`,
		],
		// Extensions need full Chromium (new headless), not the headless shell.
		...(executablePath ? { executablePath } : { channel: "chromium" }),
		headless: true,
	});
	worker =
		context.serviceWorkers()[0] ??
		(await context.waitForEvent("serviceworker"));
	extensionId = new URL(worker.url()).host;
});

test.afterAll(async () => {
	await context.close();
	await new Promise((resolve) => server.close(resolve));
});

/** Pictures of the popup, light and dark, when `e2e-one.yml` runs this. */
async function shoot(popup: Page, name: string) {
	if (process.env.E2E_PROOF_SHOTS !== "1") {
		return;
	}
	const one = async (colorScheme: "dark" | "light") => {
		await popup.emulateMedia({ colorScheme });
		await popup.locator("body").screenshot({
			path: test.info().outputPath(`${name}-${colorScheme}.png`),
		});
	};
	await one("light");
	await one("dark");
	await popup.emulateMedia({ colorScheme: null });
}

const alarm = () =>
	worker.evaluate(() => chrome.alarms.get("unread-notifications"));

test("signed out: the popup uses /viewer and the badge poll backs off", async () => {
	// onInstalled refreshed the badge: the summary answered 401.
	await expect.poll(async () => (await alarm())?.periodInMinutes).toBe(15);

	const popup = await context.newPage();
	const failed: string[] = [];
	popup.on("response", (res) => {
		if (res.status() >= 400) {
			failed.push(`${res.status()} ${res.url()}`);
		}
	});
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await expect(popup.getByText("Not signed in")).toBeVisible();
	expect(site.requests).toContain("/api/core/viewer");
	expect(site.requests).not.toContain("/api/core/me");
	// No 401 from the popup itself.
	expect(failed).toEqual([]);
	await shoot(popup, "signed-out");
	await popup.close();
});

test("signed in: the popup restores per-minute polling and the badge", async () => {
	site.signedIn = true;
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await expect(popup.getByText("Pyrolysis")).toBeVisible();
	await expect.poll(async () => (await alarm())?.periodInMinutes).toBe(1);
	await expect
		.poll(() => worker.evaluate(() => chrome.action.getBadgeText({})))
		.toBe("3");
	// Chrome's own small size for extension pages must not win: every line is
	// at least 12px, in the bundled font.
	const text = await popup.evaluate(async () => {
		await document.fonts.ready;
		const sizes = [...document.querySelectorAll("main *")]
			.filter((el) => el.textContent?.trim())
			.map((el) => Number.parseFloat(getComputedStyle(el).fontSize));
		return {
			font: document.fonts.check('14px "Hanken Grotesk"'),
			smallest: Math.min(...sizes),
		};
	});
	expect(text.font).toBe(true);
	expect(text.smallest).toBeGreaterThanOrEqual(12);
	await shoot(popup, "signed-in");
	await popup.close();
});

test("a failed server list says so and can be tried again", async () => {
	site.serversDown = true;
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	await expect(
		popup.getByText("Could not load the servers: titan.tf did not answer.")
	).toBeVisible();
	await expect(popup.getByText("No live servers right now.")).toHaveCount(0);
	await shoot(popup, "servers-down");
	site.serversDown = false;
	await popup.getByRole("button", { name: "Try again" }).click();
	// Servers can have one name: the region and the map tell them apart.
	const rows = popup.getByRole("link", { name: "Stub MvM" });
	await expect(rows).toHaveCount(3);
	const row = rows.filter({ hasText: "EU · X" });
	await expect(row).toHaveAttribute("href", SERVER.connectUrl);
	await expect(row).toContainText("4/10");
	await expect(row).not.toContainText("Password");
	await expect(rows.filter({ hasText: "Asia · X · Password" })).toHaveCount(1);
	// No seats reported yet: the count stays empty, never "0/0".
	await expect(rows.filter({ hasText: "US · X" })).not.toContainText("0/0");
	// A popup cannot navigate itself away: the link needs a tab.
	await expect(row).toHaveAttribute("target", "_blank");
	await popup.close();
});

test("a worker restart keeps the alarm schedule", async () => {
	const before = await alarm();
	expect(before?.periodInMinutes).toBe(1);
	// Stop the service worker (as Chrome does after ~30 s idle), then wake it:
	// its start must not re-create (and so reschedule) the alarm.
	const page = await context.newPage();
	await page.goto(`chrome-extension://${extensionId}/popup.html`);
	const cdp = await context.newCDPSession(page);
	const status: string[] = [];
	let versionId = "";
	cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
		for (const { runningStatus, versionId: id } of versions) {
			versionId = id;
			status.push(runningStatus);
		}
	});
	await cdp.send("ServiceWorker.enable");
	await expect.poll(() => versionId).not.toBe("");
	await cdp.send("ServiceWorker.stopWorker", { versionId });
	await expect.poll(() => status.at(-1)).toBe("stopped");
	await page.evaluate(() =>
		chrome.runtime.sendMessage("wake").catch(() => undefined)
	);
	await expect.poll(() => status.at(-1)).toBe("running");
	// Give the restarted worker's main() time to run.
	await page.waitForTimeout(1000);
	const after = await page.evaluate(() =>
		chrome.alarms.get("unread-notifications")
	);
	expect(after?.scheduledTime).toBe(before?.scheduledTime);
	await page.close();
});

test("the popup opens the bundled third-party license notices", async () => {
	const popup = await context.newPage();
	await popup.goto(`chrome-extension://${extensionId}/popup.html`);
	const opened = context.waitForEvent("page");
	await popup.getByRole("button", { name: "Open-source licenses" }).click();
	const notices = await opened;
	await notices.waitForLoadState();
	expect(notices.url()).toBe(
		`chrome-extension://${extensionId}/THIRD_PARTY_NOTICES.txt`
	);
	const text = (await notices.textContent("body")) ?? "";
	// React (MIT) is bundled into the popup: its notice must ship with it.
	expect(text).toContain("\nreact 19.");
	expect(text).toContain("Permission is hereby granted");
	await notices.close();
});
