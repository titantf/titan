/// <reference types="bun" />

// Code a page needs only after a press, or never, stays out of the page's first
// scripts: each file here is on a page near its size budget, and one plain
// import of the named part would put all of it back.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const STATIC_IMPORT_RE = /^import\s(?!type\b)[^;]*?from\s+"([^"]+)";/gm;
const imports = (file: string) => {
	const source = readFileSync(new URL(file, import.meta.url), "utf8");
	return [...source.matchAll(STATIC_IMPORT_RE)].map((m) => m[1]);
};

const MENU = "@hype/ui/components/dropdown-menu";

const KEPT_OUT = [
	["../social/insights/pick-menu.tsx", MENU],
	["../social/insights/pick-menu.tsx", "./pick-menu-popup"],
	["../workshop/submission-card.tsx", MENU],
	["../workshop/submission-card.tsx", "./submission-card-menu"],
	[
		"../servers/play/launcher-banner.tsx",
		"@/components/launcher/launcher-promo-view",
	],
	["../commerce/site-shop.ts", "@hype/contracts/flair-words"],
] as const;

describe("the first scripts of a page", () => {
	test.each(KEPT_OUT)("%s does not import %s", (file, part) => {
		const found = imports(file);
		expect(found.length).toBeGreaterThan(0);
		expect(found).not.toContain(part);
	});
});
