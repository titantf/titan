// The look of the released Titan Launcher where it was wrong before (#5924,
// #5985, #5987 to #5992): the HUD builder's cards while they load and when they
// can't, what scrolls under the builder's steps and the Feed's tabs, a pack's
// button, a pack list that didn't load, the time on Sounds, the side menu
// without titan.tf, and the season at midnight. Each one is measured and shot
// at 900 and 1440 px. The window's own questions fail on demand (`titan-look`),
// and Windows' real clock goes to a minute before midnight and back. Runs after
// launcher-shots.mjs in the open launcher, on a throwaway machine
// (.github/workflows/launcher-shots.yml).
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";

import {
	browser,
	expect,
	invoke,
	main,
	open,
	sleep,
	WAIT_MS,
} from "./launcher-page.mjs";

const OUT = process.env.SHOT_OUT ?? "shots";
const HEIGHT = 760;
const WIDTHS = [900, 1440];
const THEMES = ["light", "dark"];
/** The season is looked at every half minute; the rest is this script's own. */
const SEASON_MS = 35_000;
const MINUTE_MS = 60_000;
/** The packs whose page has a button under "Made by". */
const WITH_BUTTON = [
	"mvm-upgrades",
	"mvm-upgrades-premium",
	"particle-reduction",
	"mysthud",
];

/** That button, by where it goes. */
const ITS_PAGE = /^(?:GameBanana|Website)$/u;

const cdp = await main.context().newCDPSession(main);
const see = (locator) => locator.waitFor({ timeout: WAIT_MS });
const press = (name) => main.getByRole("button", { exact: true, name });

async function resize(width) {
	await cdp.send("Emulation.setDeviceMetricsOverride", {
		deviceScaleFactor: 2,
		height: HEIGHT,
		mobile: false,
		width,
	});
	await sleep(1500);
}

async function shoot(file) {
	const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
	await writeFile(`${OUT}/look-${file}.png`, Buffer.from(data, "base64"));
}

/** Which question goes wrong from now on; it outlives a reload. */
const fail = (what) =>
	main.evaluate((value) => localStorage.setItem("titan-look", value), what);

/** In the window, before its own scripts: the questions that go wrong. */
function answerWrong() {
	const real = window.fetch.bind(window);
	const reply = (body, state) =>
		new Response(JSON.stringify(body), {
			headers: { "content-type": "application/json", "Tauri-Response": state },
		});
	const error = { code: "NETWORK", message: "titan.tf did not answer." };
	window.fetch = (input, init) => {
		const url = new URL(input?.url ?? input, location.href);
		const wrong = localStorage.getItem("titan-look");
		if (url.hostname !== "ipc.localhost" || !wrong) {
			return real(input, init);
		}
		const command = url.pathname.slice(1);
		if (command === "get_account" && wrong === "account") {
			return Promise.resolve(reply(error, "error"));
		}
		if (command === "list_content_packs" && wrong === "packs") {
			return real(input, init).then(async (response) =>
				reply(
					{ ...(await response.json()), offlineReason: error.message },
					"ok"
				)
			);
		}
		if (command === "site_api" && wrong.startsWith("hud")) {
			const { path } = JSON.parse(init.body);
			if (path.startsWith("/api/hud/defaults")) {
				return wrong === "hud-slow"
					? new Promise(() => undefined)
					: Promise.resolve(reply(error, "error"));
			}
		}
		return real(input, init);
	};
}

/** Measures and shoots the open page at both widths. */
async function atBoth(file, measure) {
	for (const width of WIDTHS) {
		await resize(width);
		await measure(width);
		await shoot(`${file}-${width}`);
	}
	await resize(WIDTHS[0]);
}

/** "Build your own" on HUDs: placeholders, then the error, then Retry (#5985). */
async function hudCards(theme) {
	const build = main.getByRole("region", { name: "Build your own" });
	await fail("hud-slow");
	await open("huds", theme);
	await atBoth(`5985-loading-${theme}`, async (width) => {
		const waiting = await build.locator('[data-slot="skeleton"]').count();
		expect(
			waiting > 0,
			`#5985 ${width}: ${waiting} placeholders while loading`
		);
	});
	await fail("hud-down");
	await open("huds", theme);
	const alert = build.getByRole("alert");
	await see(alert.getByRole("button", { exact: true, name: "Retry" }));
	await atBoth(`5985-error-${theme}`, async (width) => {
		const box = await alert.evaluate((element) => {
			const button = element.querySelector("button");
			const round = Number.parseFloat(getComputedStyle(button).borderRadius);
			return {
				icon: Boolean(element.querySelector(":scope > svg")),
				round: round >= button.getBoundingClientRect().height / 2,
				title: element.querySelector('[data-slot="alert-title"]')?.innerText,
			};
		});
		expect(
			box.icon && box.round && box.title,
			`#5985 ${width}: an icon, "${box.title}" and a round Retry`
		);
	});
	await fail("");
	await alert.getByRole("button", { exact: true, name: "Retry" }).click();
	await see(build.getByRole("button").first());
	await alert.waitFor({ state: "detached", timeout: WAIT_MS });
	expect(true, "#5985: Retry brings the cards");
}

/**
 * Scrolls the page of a bar that stays, and looks through a grid of points on
 * the bar and `above` px over it: nothing of the page may be on top there.
 */
const under = (strip, above) =>
	strip.evaluate(async (element, room) => {
		const body = element.closest('[data-slot="page-body"]');
		const canvas = document.createElement("canvas").getContext("2d");
		const found = { alpha: 255, points: 0, stuck: 0, through: [] };
		for (let top = 0; top <= 600; top += 30) {
			body.scrollTo({ behavior: "instant", top });
			await new Promise((done) => setTimeout(done, 100));
			const box = element.getBoundingClientRect();
			const next = element.nextElementSibling?.getBoundingClientRect();
			if (!next || next.top > box.bottom - 40) {
				continue;
			}
			found.stuck += 1;
			canvas.clearRect(0, 0, 1, 1);
			canvas.fillStyle = getComputedStyle(element).backgroundColor;
			canvas.fillRect(0, 0, 1, 1);
			const [, , , alpha] = canvas.getImageData(0, 0, 1, 1).data;
			found.alpha = Math.min(found.alpha, alpha);
			for (let y = box.top - room + 1; y < box.bottom - 1; y += 6) {
				for (let x = box.left + 6; x < box.right - 6; x += 12) {
					const hit = document.elementFromPoint(x, y);
					found.points += 1;
					if (body.contains(hit) && hit !== body && !element.contains(hit)) {
						found.through.push(hit.tagName);
					}
				}
			}
		}
		return found;
	}, above);

async function bar(issue, name, theme, locator, above) {
	await see(locator);
	await atBoth(`${issue}-${name}-${theme}`, async (width) => {
		const { alpha, points, stuck, through } = await under(locator, above);
		expect(
			stuck > 0 && alpha === 255 && through.length === 0,
			`#${issue} ${width}: scrolled under the bar ${stuck} times, solid ${alpha} of 255, ${through.length} of ${points} points show the page`
		);
	});
}

/** The builder's steps hide the cards that scroll by (#5987). */
async function builderSteps(theme) {
	await open("huds/builder", theme);
	const steps = main.getByRole("tablist", { name: "Steps" });
	await see(steps);
	await sleep(3000);
	await bar(5987, "builder", theme, steps.locator(".."), 28);
}

/** The Feed's tabs hide the posts that scroll by (#5991). */
async function feedTabs(theme) {
	await open("feed", theme);
	await see(main.locator(".site-feed article").first());
	await bar(5991, "feed", theme, main.locator(".site-feed .feed-bar"), 24);
}

/** The button on a pack's page has room above it (#5988). */
async function madeBy(theme) {
	const { packs } = await invoke("list_content_packs");
	const key = WITH_BUTTON.find((one) => packs.some((pack) => pack.key === one));
	expect(key, `#5988: the page of ${key}`);
	await open(`downloads/${key}`, theme);
	const button = main.getByRole("button", { name: ITS_PAGE });
	await see(button);
	await button.scrollIntoViewIfNeeded();
	await atBoth(`5988-made-by-${theme}`, async (width) => {
		await button.scrollIntoViewIfNeeded();
		const room = await button.evaluate((element) => {
			const line = element.parentElement.previousElementSibling;
			return (
				element.getBoundingClientRect().top -
				line.getBoundingClientRect().bottom
			);
		});
		expect(room >= 8, `#5988 ${width}: ${room} px above the button`);
	});
}

/** "The pack list didn't load" has room inside and below (#5989). */
async function packNotice(theme) {
	await fail("packs");
	await open("downloads", theme);
	const notice = main
		.getByRole("alert")
		.filter({ hasText: "The pack list didn't load" });
	await see(notice.getByRole("button", { exact: true, name: "Retry" }));
	await atBoth(`5989-notice-${theme}`, async (width) => {
		const { below, inside } = await notice.evaluate((element) => {
			const box = element.getBoundingClientRect();
			const icon = element.querySelector("svg").getBoundingClientRect();
			const button = element.querySelector("button").getBoundingClientRect();
			const next = element.nextElementSibling.getBoundingClientRect();
			return {
				below: next.top - box.bottom,
				inside: Math.min(
					icon.left - box.left,
					icon.top - box.top,
					box.bottom - button.bottom
				),
			};
		});
		expect(
			inside >= 14 && below >= 20,
			`#5989 ${width}: at least ${inside} px inside, ${below} px to the next heading`
		);
	});
}

/** The time of a sound stays on one line (#5990). */
async function soundTimes(theme) {
	await open("downloads/sounds", theme);
	await see(main.locator(".dl-sound .dl-meta").first());
	await atBoth(`5990-sounds-${theme}`, async (width) => {
		const rows = await main.locator(".dl-sound .dl-meta").evaluateAll((lines) =>
			lines.flatMap((line) => {
				const text = line.firstChild;
				if (!text?.data?.endsWith("ago")) {
					return [];
				}
				const range = document.createRange();
				range.setStart(text, text.data.lastIndexOf("·") + 2);
				range.setEnd(text, text.length);
				const tops = [...range.getClientRects()].map(({ top }) => top);
				return [new Set(tops).size];
			})
		);
		expect(
			rows.length > 0 && rows.every((count) => count === 1),
			`#5990 ${width}: the time is on one line in all ${rows.length} rows`
		);
	});
}

/** The side menu's word without titan.tf fits (#5992). */
async function sideMenu(theme) {
	await fail("account");
	await open("home", theme);
	const button = press("Offline");
	await see(button);
	await atBoth(`5992-menu-${theme}`, async (width) => {
		const cut = await button.evaluate((element) =>
			[element, ...element.querySelectorAll("*")].some(
				(piece) =>
					piece.scrollWidth > piece.clientWidth && piece.clientWidth > 0
			)
		);
		expect(
			!cut,
			`#5992 ${width}: "${await button.innerText()}" is not cut off`
		);
	});
	await button.click();
	await sleep(3000);
	await shoot(`5992-page-${theme}`);
}

const powershell = (command) =>
	execFileSync("powershell", ["-NoProfile", "-Command", command]);
const setClock = (time) =>
	powershell(
		`Set-Date ([DateTimeOffset]::FromUnixTimeMilliseconds(${Math.round(time)}).LocalDateTime) | Out-Null`
	);
const season = () =>
	main.evaluate(() => ({
		now: Date.now(),
		season:
			document.querySelector('[data-testid="season-particles"]')?.dataset
				.season ?? "none",
		stayed: window.stayed === true,
	}));

async function until(what, read, wait) {
	const end = performance.now() + wait;
	while (performance.now() < end) {
		const value = await read();
		if (value) {
			return value;
		}
		await sleep(500);
	}
	throw new Error(`did not happen: ${what}`);
}

/** One midnight in a launcher that stays open and in front (#5924). */
async function midnight(date, before, after) {
	const end = new Date(date).getTime();
	setClock(end - 2.5 * MINUTE_MS);
	// The web view takes over a changed clock within a minute.
	await until(
		"the new clock",
		async () => Math.abs((await season()).now - end) < 3 * MINUTE_MS,
		1.5 * MINUTE_MS
	);
	await main.evaluate(() => {
		localStorage.removeItem("seasonal-effects");
		setTimeout(() => location.reload(), 50);
	});
	await sleep(5000);
	await main.evaluate(() => {
		window.stayed = true;
	});
	const first = await season();
	await shoot(`5924-${before}-before-midnight`);
	expect(
		first.now < end && first.season === before,
		`#5924: ${before} ${Math.round((end - first.now) / 1000)} s before midnight`
	);
	const changed = await until(
		`${after} after midnight`,
		async () => {
			const now = await season();
			return now.season === after && now;
		},
		3 * MINUTE_MS
	);
	await sleep(3000);
	await shoot(`5924-${after}-after-midnight`);
	const late = changed.now - end;
	expect(
		changed.stayed && late >= 0 && late <= SEASON_MS,
		`#5924: ${after} ${Math.round(late / 1000)} s after midnight, in the same open window`
	);
}

async function midnights() {
	const real = Date.now() - performance.now();
	powershell(
		"Stop-Service w32time, vmictimesync -Force -ErrorAction SilentlyContinue; exit 0"
	);
	await main.emulateMedia({ reducedMotion: "no-preference" });
	await open("home", "dark");
	try {
		await midnight("2026-12-31T00:00:00", "christmas", "new_year");
		await midnight("2027-01-03T00:00:00", "new_year", "none");
	} finally {
		setClock(real + performance.now());
	}
}

const failed = [];
/** One part; the others still run when it stops. */
async function part(name, steps) {
	try {
		await fail("");
		await steps();
	} catch (error) {
		failed.push(name);
		console.log(`::error::${name}: ${error.message}`);
		await shoot(`${name}-stopped`).catch(() => undefined);
	}
}

const PARTS = {
	builderSteps,
	feedTabs,
	hudCards,
	madeBy,
	packNotice,
	sideMenu,
	soundTimes,
};
await main.addInitScript(answerWrong);
await resize(WIDTHS[0]);
for (const theme of THEMES) {
	for (const [name, steps] of Object.entries(PARTS)) {
		await part(`${name}-${theme}`, () => steps(theme));
	}
}
await part("midnights", midnights);
await browser.close();
if (failed.length > 0) {
	throw new Error(`stopped: ${failed.join(", ")}`);
}
