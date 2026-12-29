// A tap that changes the page shows at once on a phone (titan#4584): what was
// tapped looks pressed and a line fills in the phone bar until the next page is
// there. The line of the phone is slowed down after the first page.
import {
	type Browser,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import { forceTheme } from "../fixtures";
import { quietNetwork } from "../quiet-network";
import { openSession } from "./helpers";

// Times are measured here, so these tests run one by one, and no trace is
// recorded: it copies the whole page at the moment of each tap.
test.describe.configure({ mode: "serial" });
test.use({ trace: "off" });

const PHONE = { height: 844, width: 390 };
const BAR = "[data-quiet-bar]";
const LINE = `${BAR} .nav-progress`;
/** The player sees something this soon after the tap. */
const AT_ONCE_MS = 100;
const CAREER = "/leaderboards/career";
const ARRIVES = { timeout: 45_000 };
/** A player's row, not one that holds its place while the board loads. */
const PLAYER = 'main a[href^="/u/"]:not([href^="/u/sample-"])';

interface Seen {
	/** When the finger was lifted, or the script asked for the page. */
	from: number;
	/** How long after `from` the page got the tap. */
	heard: number;
	/** The page was marked as being left, for its 3D figures to wait. */
	left: boolean;
	said: string[];
	/** How long after `from` the first sign came; -1 while there is none. */
	sign: number;
}
type Watched = Window & { __seen: Seen };

/** Runs in the page from its first moment. */
function watchSigns() {
	const seen: Seen = {
		from: 0,
		heard: 0,
		left: false,
		said: [],
		sign: -1,
	};
	(window as unknown as Watched).__seen = seen;
	document.addEventListener(
		"click",
		(event) => {
			seen.from = event.timeStamp;
			seen.heard = performance.now() - event.timeStamp;
			seen.left = false;
			seen.sign = -1;
		},
		true
	);
	let said = "";
	new MutationObserver(() => {
		const { leaving, navigating } = document.documentElement.dataset;
		seen.left ||= leaving !== undefined;
		if (navigating === "run" && seen.sign < 0) {
			seen.sign = performance.now() - seen.from;
		}
		const words = document.querySelector("[data-nav-status]")?.textContent;
		if (words && words !== said) {
			seen.said.push(words);
		}
		said = words ?? "";
	}).observe(document, {
		attributeFilter: ["data-leaving", "data-navigating"],
		attributes: true,
		characterData: true,
		childList: true,
		subtree: true,
	});
}

const seenOf = (page: Page) =>
	page.evaluate(() => (window as unknown as Watched).__seen);

async function openPhone(browser: Browser, path: string) {
	const { context, page } = await openSession(browser, "user", { touch: true });
	await page.setViewportSize(PHONE);
	await page.addInitScript(watchSigns);
	await page.goto(path);
	await quietNetwork(page, 8000);
	await expect(page.locator(BAR)).toBeVisible();
	const cdp = await context.newCDPSession(page);
	await cdp.send("Network.enable");
	/** Every answer takes `latency` ms longer; 0 is the full speed again. */
	const slow = (latency: number) =>
		cdp.send("Network.emulateNetworkConditions", {
			downloadThroughput: latency ? 200_000 : -1,
			latency,
			offline: false,
			uploadThroughput: -1,
		});
	return { context, page, slow };
}

const loading = (page: Page) => page.locator("html[data-navigating='run']");

/**
 * The sign came at once, and the line is in view. A page the phone still has is
 * there before anyone can look at the line: `kept` asks for the sign alone.
 */
async function expectSign(page: Page, what: string, kept = false) {
	if (!kept) {
		await expect(loading(page), what).toBeAttached();
	}
	await expect
		.poll(async () => (await seenOf(page)).sign, { message: what })
		.toBeGreaterThanOrEqual(0);
	const { heard, sign } = await seenOf(page);
	const time = `${what}: first sign ${Math.round(sign)} ms after the tap, which the page got after ${Math.round(heard)} ms`;
	console.log(time);
	// Other tests share the machine and can hold the tap up on its way to the
	// page: the page answers for the time from there.
	expect(sign - heard, time).toBeLessThan(AT_ONCE_MS);
	if (kept) {
		return;
	}
	await expect(page.locator(LINE)).toBeInViewport();
	await expect(page.locator(LINE)).toHaveCSS("opacity", "1");
}

/** The next page is there and the line is gone. */
async function expectArrived(page: Page, path: string) {
	await expect.poll(() => new URL(page.url()).pathname, ARRIVES).toBe(path);
	await expect(page.locator("html[data-navigating]")).toHaveCount(0, ARRIVES);
	await expect(page.locator("[data-nav-pending]")).toHaveCount(0);
	await expect(page.locator("html[data-leaving]")).toHaveCount(0);
	await expect(page.locator(LINE)).toHaveCSS("opacity", "0");
}

/** When the document began. It stays the same until the site is loaded anew. */
const bornOf = (page: Page) => page.evaluate(() => performance.timeOrigin);

const pathOf = async (link: Locator) =>
	new URL((await link.getAttribute("href")) ?? "", "http://x").pathname;

/** Asks for a page the way a button's code does, or goes back. */
const go = (page: Page, where: "back" | "forward" | `/${string}`) =>
	page.evaluate((to) => {
		const { __seen, next } = window as unknown as Watched & {
			next: { router: { push: (href: string) => void } };
		};
		__seen.from = performance.now();
		__seen.heard = 0;
		__seen.sign = -1;
		if (to === "back") {
			window.history.back();
		} else if (to === "forward") {
			window.history.forward();
		} else {
			next.router.push(to);
		}
	}, where);

test("every page change shows at once on a slow phone and ends with the page", async ({
	browser,
}, info) => {
	test.setTimeout(240_000);
	const { page, slow } = await openPhone(browser, CAREER);
	const born = await bornOf(page);
	await slow(1200);

	// A tab of the phone bar, from down the page.
	await page.mouse.wheel(0, 600);
	await quietNetwork(page, 5000);
	await page.waitForTimeout(500);
	const search = page.locator(`${BAR} a[href="/search"]`);
	await search.tap();
	await expectSign(page, "a tab of the bar");
	await expect(search).toHaveAttribute("data-nav-pending", "");
	await page.screenshot({ path: info.outputPath("bar-light.png") });
	expect((await seenOf(page)).left, "3D waits for the next page").toBe(true);
	await expectArrived(page, "/search");

	// Back and Forward.
	await go(page, "back");
	await expectSign(page, "Back", true);
	await expectArrived(page, CAREER);
	await go(page, "forward");
	await expectSign(page, "Forward", true);
	await expectArrived(page, "/search");

	// A button whose code opens a page.
	await go(page, CAREER);
	await expectSign(page, "a button", true);
	await expectArrived(page, CAREER);

	// A tab of the section, and a link in the page.
	for (const [what, selector] of [
		["a tab of the section", 'nav a[href="/leaderboards/playtime"]'],
		["a link in the page", PLAYER],
	] as const) {
		const link = page.locator(selector).filter({ visible: true }).first();
		const path = await pathOf(link);
		await link.tap();
		await expectSign(page, what);
		await expectArrived(page, path);
		expect(await bornOf(page), `${what} does not load the site anew`).toBe(
			born
		);
		if (what === "a tab of the section") {
			await expect(page.locator(PLAYER).first()).toBeVisible(ARRIVES);
		}
	}
});

test("a profile opens before the code of the cards below it is there", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	const { page } = await openPhone(browser, CAREER);
	// The file of the Medals card stays away until the page has been seen.
	let held = 0;
	let release: () => void = () => undefined;
	const seen = new Promise<void>((done) => {
		release = done;
	});
	await page.route("**/_next/static/**/*.js*", async (route) => {
		const response = await route.fetch();
		if ((await response.text()).includes("profile-medals-")) {
			held += 1;
			await seen;
		}
		await route.fulfill({ response });
	});
	const link = page.locator(PLAYER).filter({ visible: true }).first();
	const path = await pathOf(link);
	await link.tap();
	await expectArrived(page, path);
	const tabs = page.getByRole("navigation", { exact: true, name: "Profile" });
	await expect(tabs).toBeVisible();
	await expect.poll(() => held, ARRIVES).toBeGreaterThan(0);
	release();
	await page.unrouteAll({ behavior: "wait" });
});

test("the line ends when a page does not load, and when another tap takes over", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	const { page, slow } = await openPhone(browser, CAREER);
	const search = page.locator(`${BAR} a[href="/search"]`);
	const servers = page.locator(`${BAR} a[href="/servers"]`);

	// The page's data does not come: Next.js loads the page anew instead.
	const DATA = /[?&]_rsc=/;
	await page.route(DATA, (route) => route.abort());
	await search.tap();
	await expectArrived(page, "/search");
	await page.unroute(DATA);
	await quietNetwork(page, 5000);

	await slow(1500);
	await page.locator(`${BAR} a[href="/"]`).tap();
	await expectSign(page, "the first tap");
	await servers.tap();
	await expectSign(page, "the second tap");
	await expect(page.locator("[data-nav-pending]")).toHaveCount(1);
	await expect(servers).toHaveAttribute("data-nav-pending", "");
	await expectArrived(page, "/servers");
});

test("a slow page is announced once, and the line stands still without motion", async ({
	browser,
}, info) => {
	test.setTimeout(120_000);
	const { page, slow } = await openPhone(browser, CAREER);
	await page.emulateMedia({ reducedMotion: "reduce" });
	await forceTheme(page, "dark");
	await page.reload();
	await quietNetwork(page, 8000);
	await slow(2000);
	await page.locator(`${BAR} a[href="/search"]`).tap();
	await expectSign(page, "without motion");
	const places = await page.locator(LINE).evaluate(async (line) => {
		const place = () => getComputedStyle(line, "::after").transform;
		await new Promise((done) => setTimeout(done, 100));
		const first = place();
		await new Promise((done) => setTimeout(done, 500));
		return [first, place()];
	});
	expect(places[0]).toBe(places[1]);
	expect(places[0]).toContain("0.9");
	await page.screenshot({ path: info.outputPath("bar-dark.png") });
	await expect(page.locator("[data-nav-status]")).toHaveText(
		"Loading the page"
	);
	await expectArrived(page, "/search");
	await expect(page.locator("[data-nav-status]")).toHaveText("");
	expect((await seenOf(page)).said).toEqual(["Loading the page"]);
});
