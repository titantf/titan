/// <reference types="bun" />
/**
 * The pages visitors see while the site is closed say Titan (the brand since
 * e4bd8cf9c): on 12 Dec /maintenance still showed an "H hype" header.
 * Covers the proxy's plain-HTML page (maintenance switch and API down) and
 * the shell-styled status layout (/maintenance, /banned, /setup).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { MARK_VIEW_BOX, markSvg } from "@/lib/brand-mark";
import { NOTHING_SET } from "./api-down-copy";
import { maintenancePageHtml } from "./maintenance";
import { statusPageHtml } from "./status-html";

const OLD_BRAND = /\bhype\b/i;
const STATUS_LAYOUT = new URL("../app/(status)/layout.tsx", import.meta.url);
const STATUS_HEADER = new URL(
	"../components/core/status-header.tsx",
	import.meta.url
);

const apiDownHtml = statusPageHtml({
	description: "Back soon.",
	detail: null,
	recheck: { everySeconds: 30, nonce: "n", time: null },
	title: "titan.tf is updating.",
});

describe("status pages say Titan", () => {
	for (const [name, html] of [
		["maintenance switch", maintenancePageHtml(NOTHING_SET)],
		["API down", apiDownHtml],
	] as const) {
		test(`${name}: the Titan mark and name link home`, () => {
			expect(html).toContain(
				`<a class="brand" href="/" aria-label="Titan home">${markSvg("mark")}<span aria-hidden="true">Titan</span></a>`
			);
		});

		test(`${name}: the footer names Titan`, () => {
			expect(html).toContain(
				`<span class="owner">© ${new Date().getFullYear()} Titan</span> · `
			);
		});

		test(`${name}: never the old brand`, () => {
			expect(html).not.toMatch(OLD_BRAND);
		});
	}

	test("the mark is the logo's geometry, decoration only", () => {
		const svg = markSvg("mark");
		expect(svg).toContain(`viewBox="${MARK_VIEW_BOX}"`);
		expect(svg).toContain('aria-hidden="true"');
		expect(svg).toContain('fill="currentColor"');
	});
});

describe("the status layout says Titan", () => {
	const layout = readFileSync(STATUS_LAYOUT, "utf8");
	const source = readFileSync(STATUS_HEADER, "utf8");

	test("it renders the Titan lockup linking home", () => {
		expect(layout).toContain("<StatusHeader />");
		expect(source).toContain('import { Logo } from "@/components/site/logo";');
		expect(source).toContain('aria-label="Titan home"');
		expect(source).toContain("<Logo ");
	});

	test("no trace of the old brand", () => {
		expect(layout + source).not.toMatch(OLD_BRAND);
	});
});
