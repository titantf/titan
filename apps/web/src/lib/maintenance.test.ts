/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { DEFAULT_WHAT, IMPORT_DETAIL, NOTHING_SET } from "./api-down-copy";
import { EXTERNAL_LINKS } from "./legacy-redirects";
import {
	MAINTENANCE_TITLE,
	maintenanceAction,
	maintenanceConfig,
	maintenanceCopy,
	maintenanceEta,
	maintenancePageHtml,
	parseAllowList,
} from "./maintenance";
import { statusPageHtml } from "./status-html";

describe("maintenanceAction", () => {
	const on = { allowIps: "203.0.113.5, 2001:db8::1", enabled: true };

	test("off: everything passes", () => {
		expect(
			maintenanceAction({ enabled: false, ip: null, pathname: "/forum" })
		).toBe("pass");
	});

	test("on: pages render the maintenance screen, the API answers 503", () => {
		expect(
			maintenanceAction({ ...on, ip: "198.51.100.7", pathname: "/" })
		).toBe("page");
		expect(
			maintenanceAction({ ...on, ip: "198.51.100.7", pathname: "/forum/tags" })
		).toBe("page");
		expect(
			maintenanceAction({
				...on,
				ip: "198.51.100.7",
				pathname: "/api/market/buy",
			})
		).toBe("api");
		expect(
			maintenanceAction({ ...on, ip: null, pathname: "/api/auth/session" })
		).toBe("api");
	});

	test("on: the maintenance page itself is not rewritten again", () => {
		expect(
			maintenanceAction({ ...on, ip: null, pathname: "/maintenance" })
		).toBe("pass");
	});

	test("on: allow-listed staff IPs pass everywhere", () => {
		for (const ip of ["203.0.113.5", "2001:db8::1"]) {
			expect(maintenanceAction({ ...on, ip, pathname: "/" })).toBe("pass");
			expect(maintenanceAction({ ...on, ip, pathname: "/api/core/me" })).toBe(
				"pass"
			);
		}
	});

	test("an /api-prefixed page path is not mistaken for the API", () => {
		expect(maintenanceAction({ ...on, ip: null, pathname: "/apply" })).toBe(
			"page"
		);
	});
});

test("parseAllowList splits commas and whitespace", () => {
	expect([...parseAllowList(" 1.2.3.4,5.6.7.8  9.9.9.9 ,")]).toEqual([
		"1.2.3.4",
		"5.6.7.8",
		"9.9.9.9",
	]);
	expect(parseAllowList(undefined).size).toBe(0);
});

describe("maintenanceConfig (runtime environment, not the build)", () => {
	test("reads the switch and allow-list from the given environment", () => {
		expect(
			maintenanceConfig({
				MAINTENANCE_ALLOW_IPS: " 203.0.113.7 ",
				MAINTENANCE_MODE: "true",
			})
		).toEqual({ allowIps: "203.0.113.7", enabled: true });
		expect(maintenanceConfig({ MAINTENANCE_MODE: "1" }).enabled).toBe(true);
		expect(maintenanceConfig({ MAINTENANCE_MODE: "TRUE" }).enabled).toBe(true);
	});

	test("unset, empty or false is off", () => {
		expect(maintenanceConfig({})).toEqual({ allowIps: "", enabled: false });
		expect(maintenanceConfig({ MAINTENANCE_MODE: "" }).enabled).toBe(false);
		expect(maintenanceConfig({ MAINTENANCE_MODE: "false" }).enabled).toBe(
			false
		);
	});

	test("defaults to process.env at call time", () => {
		const before = process.env.MAINTENANCE_MODE;
		process.env.MAINTENANCE_MODE = "true";
		try {
			expect(maintenanceConfig().enabled).toBe(true);
		} finally {
			if (before === undefined) {
				delete process.env.MAINTENANCE_MODE;
			} else {
				process.env.MAINTENANCE_MODE = before;
			}
		}
	});
});

describe("maintenanceConfig with varlock's injected build values", () => {
	test("the value the process was started with wins over the injected one", () => {
		// process.env after varlock injected the build's `false`; the
		// container was started with MAINTENANCE_MODE=true.
		expect(
			maintenanceConfig(
				{ MAINTENANCE_ALLOW_IPS: "", MAINTENANCE_MODE: "false" },
				{ MAINTENANCE_ALLOW_IPS: "203.0.113.7", MAINTENANCE_MODE: "true" }
			)
		).toEqual({ allowIps: "203.0.113.7", enabled: true });
	});

	test("keys the process was not started with come from process.env", () => {
		expect(
			maintenanceConfig({ MAINTENANCE_MODE: "true" }, { PATH: "/bin" }).enabled
		).toBe(true);
	});
});

describe("MAINTENANCE_ETA", () => {
	test("read from the running process, trimmed; empty when unset", () => {
		expect(
			maintenanceEta(
				{ MAINTENANCE_ETA: "" },
				{ MAINTENANCE_ETA: " 2026-12-09T14:30:00+08:00 " }
			)
		).toBe("2026-12-09T14:30:00+08:00");
		expect(maintenanceEta({})).toBe("");
	});
});

/** 13 Dec 2026, 13:00 SGT; the import is planned to end 16:30 SGT. */
const NOW = Date.parse("2026-12-13T13:00:00+08:00");
const IMPORTING = { until: "2026-12-13T16:30:00+08:00", what: DEFAULT_WHAT };

describe("maintenance switch copy", () => {
	test("nothing set: closed for maintenance, no invented time, no import claimed", () => {
		expect(maintenanceCopy(NOTHING_SET, NOW)).toEqual({
			back: "Back soon.",
			detail: null,
			title: MAINTENANCE_TITLE,
		});
		expect(MAINTENANCE_TITLE).toBe("titan.tf is closed for maintenance.");
	});

	test("importing (the cutover's status file): the import, what it is, when it is back", () => {
		expect(maintenanceCopy(IMPORTING, NOW)).toEqual({
			back: "Back about 16:30 SGT.",
			detail: IMPORT_DETAIL,
			title: "titan.tf is importing data.",
		});
	});

	test("importing without a time: Back soon.", () => {
		expect(maintenanceCopy({ until: null, what: DEFAULT_WHAT }, NOW).back).toBe(
			"Back soon."
		);
	});

	test("the time passed: Back soon. (never a time in the past)", () => {
		expect(
			maintenanceCopy(IMPORTING, Date.parse("2026-12-13T17:00:00+08:00")).back
		).toBe("Back soon.");
	});

	test("another phrase from the status file: its headline, no import line", () => {
		expect(
			maintenanceCopy({ until: null, what: "moving servers" }, NOW)
		).toEqual({
			back: "Back soon.",
			detail: null,
			title: "titan.tf is moving servers.",
		});
	});
});

describe("status pages from the proxy", () => {
	test("the maintenance page with nothing set: no generic copy, Titan, where to follow", () => {
		const html = maintenancePageHtml(NOTHING_SET, { now: NOW });
		expect(html).toContain(`<title>${MAINTENANCE_TITLE}</title>`);
		expect(html).toContain(`<h1>${MAINTENANCE_TITLE}</h1>`);
		expect(html).toContain('<p class="line" id="back">Back soon.</p>');
		expect(html).not.toContain("Under Maintenance");
		expect(html).not.toContain("scheduled maintenance");
		expect(html).not.toContain(IMPORT_DETAIL);
		expect(html).not.toContain("<script");
	});

	test("the maintenance page while importing", () => {
		const html = maintenancePageHtml(IMPORTING, { now: NOW });
		expect(html).toContain("<title>titan.tf is importing data.</title>");
		expect(html).toContain("<h1>titan.tf is importing data.</h1>");
		expect(html).toContain(
			"We&#39;re bringing everything over from the old titan.tf site."
		);
		expect(html).toContain("Back about 16:30 SGT.");
		// The headline, then what an import is, then the time.
		expect(html.indexOf("<h1>")).toBeLessThan(html.indexOf("We&#39;re"));
		expect(html.indexOf("We&#39;re")).toBeLessThan(html.indexOf("Back about"));
		// No made-up progress.
		expect(html).not.toContain("%");
		expect(html).not.toContain("<progress");
	});

	test("where to follow: the real Discord invite and Steam group", () => {
		const html = maintenancePageHtml(IMPORTING, { now: NOW });
		expect(html).toContain(
			`Updates on <a href="${EXTERNAL_LINKS.discord}" rel="noopener">Discord</a> and the <a href="${EXTERNAL_LINKS.steamGroup}" rel="noopener">Steam group</a>.`
		);
	});

	test("with the page's nonce the theme script runs (light or dark like the site)", () => {
		const html = maintenancePageHtml(NOTHING_SET, { nonce: "n0nce" });
		expect(html).toContain('<script nonce="n0nce">');
		expect(html).not.toContain('fetch("/readyz"');
	});

	test("the API-down page escapes its text and carries the nonce", () => {
		const html = statusPageHtml({
			description: "Back soon.",
			recheck: { everySeconds: 30, nonce: "n0nce", time: null },
			title: "titan.tf is <b>moving</b> & co.",
		});
		expect(html).toContain(
			"<h1>titan.tf is &lt;b&gt;moving&lt;/b&gt; &amp; co.</h1>"
		);
		expect(html).toContain('<p class="line" id="back">Back soon.</p>');
		expect(html).toContain('<script nonce="n0nce">');
		expect(html).toContain('fetch("/readyz"');
		expect(html).toContain("var every=30;");
		expect(html).toContain("Checking again in 30 s.");
		expect(html).not.toContain("animation");
	});

	test("the API-down page with a time: SGT on the server, a slot for the visitor's time", () => {
		const html = statusPageHtml({
			description: "Back about 16:30 SGT.",
			recheck: {
				everySeconds: 30,
				nonce: "n",
				time: { iso: "2026-12-09T08:30:00.000Z", sgt: "16:30 SGT" },
			},
			title: "titan.tf is importing data.",
		});
		expect(html).toContain(
			'data-until="2026-12-09T08:30:00.000Z">Back about 16:30 SGT<span id="local"></span>.</p>'
		);
	});

	test("the chrome: a link home and the footer's links", () => {
		const html = maintenancePageHtml(NOTHING_SET);
		for (const href of ['href="/"', 'href="/help"', 'href="/rules"']) {
			expect(html).toContain(href);
		}
	});
});

const MISSING_CONDITION = /missing:\s*\[/;
const PREFETCH_503 = /maintenance === "page" && isRouterPrefetch\(request\)/;

describe("proxy matcher", () => {
	test("Next's RSC prefetches are not excluded from the maintenance switch", () => {
		// security-maintenance-prefetch-bypass: a `missing: [next-router-prefetch]`
		// matcher let any request with that header skip proxy() and render the
		// live page (200, no CSP) during maintenance. Runtime check:
		// `bun run test:ops:maintenance`.
		const source = readFileSync(
			new URL("../proxy.ts", import.meta.url),
			"utf8"
		);
		const config = source.slice(source.indexOf("export const config"));
		expect(config).not.toMatch(MISSING_CONDITION);
		expect(source).toMatch(PREFETCH_503);
	});
});
