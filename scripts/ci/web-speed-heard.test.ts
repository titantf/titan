import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { hearTap, tapSeen } from "./web-speed-heard.mjs";

const LINK = 'main a[href^="/u/"]';
const SEEN = { busy: 0, opened: 900, ready: 1200, sign: 10 };
const world = globalThis as unknown as Record<string, unknown>;
const before = world.window;

interface FakePage {
	__missed?: string;
	__tap?: Promise<typeof SEEN>;
	click: (target: unknown) => void;
	watched: number;
}

/** Something on the page: a link that fits, or anything else. */
const thing = (tag: string, name: string | null, isLink: boolean) => ({
	closest: (selector: string) => (isLink && selector === LINK ? {} : null),
	getAttribute: () => name,
	tagName: tag.toUpperCase(),
});

/** A window that hears clicks, with the page's own watch counted. */
function fakeWindow(): FakePage {
	const heard: ((event: { target: unknown }) => void)[] = [];
	const page = {
		__watchTap: () => {
			page.watched += 1;
			return Promise.resolve(SEEN);
		},
		addEventListener: (
			_: string,
			listener: (event: { target: unknown }) => void
		) => {
			heard.push(listener);
		},
		click: (target: unknown) => {
			for (const hear of heard) {
				hear({ target });
			}
		},
		watched: 0,
	};
	return page;
}

/** The browser's side: runs in the fake window, and does not wait. */
const driver = (url = "https://titan.tf/leaderboards/seasons") => ({
	evaluate: (read: () => unknown) => Promise.resolve(read()),
	url: () => url,
	waitForFunction: (isThere: () => boolean) =>
		isThere() ? Promise.resolve() : Promise.reject(new Error("Timeout")),
});
const pathOf = (url: string) => new URL(url).pathname;

let page: FakePage;
beforeEach(() => {
	page = fakeWindow();
	world.window = page;
	hearTap({ link: LINK, longest: 45_000 });
});
afterEach(() => {
	world.window = before;
});

describe("the tap measurement hears its own tap", () => {
	test("on a link that came after the page was first looked at", async () => {
		page.click(thing("a", "podium-name", true));
		expect(await tapSeen(driver(), pathOf, 1)).toEqual(SEEN);
	});

	test("once: a second click does not start the clock again", () => {
		page.click(thing("a", null, true));
		page.click(thing("a", null, true));
		page.click(thing("canvas", null, false));
		expect(page.watched).toBe(1);
		expect(page.__missed).toBeUndefined();
	});

	test("and says what got the tap when it was no link", async () => {
		page.click(thing("canvas", "podium-merc-canvas", false));
		await expect(tapSeen(driver(), pathOf, 1)).rejects.toThrow(
			"the tap was lost, it came to: canvas podium-merc-canvas"
		);
		expect(page.watched).toBe(0);
	});

	test("and says where the page is when no click came", async () => {
		await expect(tapSeen(driver(), pathOf, 1)).rejects.toThrow(
			"no click came, the page is /leaderboards/seasons"
		);
	});
});

test("the workflow brings every file the measurement needs", () => {
	const read = (path: string) =>
		readFileSync(join(import.meta.dir, path), "utf8");
	const workflow = read("../../.github/workflows/web-speed.yml");
	const files = read("web-speed-taps.mjs").matchAll(/from "\.\/(.+\.mjs)"/g);
	const names = [...files].map(([, name]) => name);
	expect(names).toContain("web-speed-heard.mjs");
	for (const name of names) {
		expect(workflow).toContain(`scripts/ci/${name}\n`);
	}
});
