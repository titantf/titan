/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { localTimePart } from "./api-down-copy";
import { API_DOWN_ANSWER_S } from "./api-recheck";
import { statusPageScript, THEME_SCRIPT } from "./status-page-script";

interface FakeElement {
	attrs: Record<string, string>;
	getAttribute: (name: string) => string | null;
	textContent: string;
}

const element = (attrs: Record<string, string> = {}): FakeElement => ({
	attrs,
	getAttribute: (name) => attrs[name] ?? null,
	textContent: "",
});

/** `Intl` whose formatters default to `timeZone` (the visitor's zone). */
const intlIn = (timeZone: string) => ({
	DateTimeFormat: class extends Intl.DateTimeFormat {
		constructor(locale: string, options: Intl.DateTimeFormatOptions) {
			super(locale, { ...options, timeZone: options.timeZone ?? timeZone });
		}
	},
});

/** 10:00 SGT, before the default `until` (16:30 SGT). */
const NOW = Date.parse("2026-12-09T02:00:00.000Z");

/** Run the page script on a fake page; returns the page and a clock to tick. */
function runPage({
	timeZone = "UTC",
	until = "2026-12-09T08:30:00.000Z",
}: {
	timeZone?: string;
	until?: string | null;
} = {}) {
	const back = element(until ? { "data-until": until } : {});
	const local = element();
	const recheck = element();
	const nodes: Record<string, FakeElement> = { back, local, recheck };
	let tick: () => void = () => undefined;
	let seen: () => void = () => undefined;
	const answers: ((res: { ok: boolean }) => void)[] = [];
	let reloads = 0;
	const clock = { now: NOW };
	const page = {
		addEventListener: (_type: string, listener: () => void) => {
			seen = listener;
		},
		getElementById: (id: string) => nodes[id] ?? null,
		hidden: false,
	};
	const FakeDate = class extends Date {
		static now = () => clock.now;
	};
	const run = new Function(
		"document",
		"Intl",
		"fetch",
		"setInterval",
		"location",
		"Date",
		statusPageScript(30)
	);
	run(
		page,
		intlIn(timeZone),
		() =>
			new Promise((resolve) => {
				answers.push(resolve);
			}),
		(fn: () => void) => {
			tick = fn;
			return 1;
		},
		{
			reload: () => {
				reloads += 1;
			},
		},
		FakeDate
	);
	return {
		answer: async (ok: boolean) => {
			answers.shift()?.({ ok });
			await new Promise((resolve) => setTimeout(resolve, 0));
		},
		asks: () => answers.length,
		back,
		clock,
		local,
		recheck,
		reloads: () => reloads,
		show: (shown: boolean) => {
			page.hidden = !shown;
			seen();
		},
		tick: (times = 1) => {
			for (let i = 0; i < times; i += 1) {
				tick();
			}
		},
	};
}

describe("the visitor's own time on the proxy page", () => {
	test("added after the SGT time, same text as the React screen", () => {
		const page = runPage({ timeZone: "UTC" });
		expect(page.local.textContent).toBe(" (8:30 AM your time)");
		expect(page.local.textContent).toBe(
			` (${localTimePart(new Date("2026-12-09T08:30:00.000Z"), "UTC")})`
		);
		expect(runPage({ timeZone: "America/New_York" }).local.textContent).toBe(
			" (3:30 AM your time)"
		);
	});

	test("left out in a zone that reads the same as SGT, or without a time", () => {
		expect(runPage({ timeZone: "Asia/Singapore" }).local.textContent).toBe("");
		expect(runPage({ until: null }).local.textContent).toBe("");
	});
});

describe("a time that passes while the page is open", () => {
	test("the line becomes Back soon., never a time in the past", () => {
		const page = runPage();
		page.back.textContent = "Back about 16:30 SGT.";
		page.tick();
		expect(page.back.textContent).toBe("Back about 16:30 SGT.");
		page.clock.now = Date.parse("2026-12-09T08:30:00.000Z");
		page.tick();
		expect(page.back.textContent).toBe("Back soon.");
	});
});

describe("re-check every 30 s", () => {
	test("counts down, asks /readyz at 0 and starts again while the API is down", async () => {
		const page = runPage();
		page.tick(29);
		expect(page.recheck.textContent).toBe("Checking again in 1 s.");
		expect(page.asks()).toBe(0);
		page.tick();
		expect(page.recheck.textContent).toBe("Checking now.");
		expect(page.asks()).toBe(1);
		page.tick(5); // no second ask while one is out
		expect(page.asks()).toBe(1);
		await page.answer(false);
		expect(page.recheck.textContent).toBe("Checking again in 30 s.");
		expect(page.reloads()).toBe(0);
	});

	test("a hidden tab asks for nothing, and once at once when shown (#1459)", async () => {
		const page = runPage();
		page.tick(10);
		page.show(false);
		page.tick(600);
		expect(page.asks()).toBe(0);
		page.show(true);
		expect(page.recheck.textContent).toBe("Checking now.");
		page.show(false);
		page.show(true); // no second ask while one is out
		expect(page.asks()).toBe(1);
		await page.answer(false);
		expect(page.recheck.textContent).toBe("Checking again in 30 s.");
		page.tick(29);
		expect(page.asks()).toBe(0);
		page.tick();
		expect(page.asks()).toBe(1);
	});

	test("an ask without an answer is given up on, and the next one follows", async () => {
		const page = runPage();
		page.tick(30);
		page.tick(API_DOWN_ANSWER_S - 1);
		expect(page.recheck.textContent).toBe("Checking now.");
		page.tick();
		expect(page.recheck.textContent).toBe("Checking again in 30 s.");
		page.tick(30);
		expect(page.asks()).toBe(2);
		// The first one ends now: the second is still out.
		await page.answer(false);
		expect(page.recheck.textContent).toBe("Checking now.");
		await page.answer(false);
		expect(page.recheck.textContent).toBe("Checking again in 30 s.");
	});

	test("the time that passes still shows in a hidden tab", () => {
		const page = runPage();
		page.show(false);
		page.clock.now = Date.parse("2026-12-09T08:30:00.000Z");
		page.tick();
		expect(page.back.textContent).toBe("Back soon.");
	});

	test("reloads once /readyz answers 200", async () => {
		const page = runPage();
		page.tick(30);
		await page.answer(true);
		expect(page.reloads()).toBe(1);
	});
});

describe("theme before the first paint", () => {
	const runTheme = (stored: string | null, prefersLight = false) => {
		const classes = new Set<string>();
		new Function(
			"localStorage",
			"window",
			"matchMedia",
			"document",
			THEME_SCRIPT
		)(
			{ getItem: () => stored },
			{ matchMedia: true },
			() => ({ matches: prefersLight }),
			{ documentElement: { classList: { add: (c: string) => classes.add(c) } } }
		);
		return classes.has("light") ? "light" : "dark";
	};

	test("the site's default is dark", () => {
		expect(runTheme(null)).toBe("dark");
		expect(runTheme("dark")).toBe("dark");
	});

	test("light, or system on a light screen", () => {
		expect(runTheme("light")).toBe("light");
		expect(runTheme("system", true)).toBe("light");
		expect(runTheme("system", false)).toBe("dark");
	});
});
