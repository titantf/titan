/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { guideAddress, isReferencePage } from "./guide-address";

const live = { docs: "https://docs.titan.tf", site: "https://titan.tf" };
const local = { docs: "http://localhost:4000", site: "http://localhost:3001" };
const read = (path: string): string =>
	readFileSync(join(import.meta.dirname, "..", path), "utf8");

describe("the address of a docs page", () => {
	test("a guide is a page of titan.tf", () => {
		expect(guideAddress("/docs/help", live)).toBe("https://titan.tf/docs/help");
		expect(guideAddress("/docs", live)).toBe("https://titan.tf/docs");
		expect(guideAddress("/", live)).toBe("https://titan.tf/docs");
		expect(guideAddress("/docs/servers#maps", live)).toBe(
			"https://titan.tf/docs/servers#maps"
		);
		expect(guideAddress("/docs/apiary", live)).toBe(
			"https://titan.tf/docs/apiary"
		);
	});

	test("the API reference and everything else stay as they are", () => {
		for (const href of [
			"/docs/api",
			"/docs/api/bans/list",
			"/docs/api#limits",
			"/llms.txt",
			"#nd-page",
			"https://titan.tf/commands",
		]) {
			expect(guideAddress(href, live)).toBe(href);
		}
	});

	test("in development this app shows the guides itself", () => {
		expect(guideAddress("/docs/help", local)).toBe("/docs/help");
		expect(guideAddress("/", local)).toBe("/");
	});
});

describe("a page of the API reference", () => {
	test("is one below /docs/api, not its front page and not a guide", () => {
		expect(isReferencePage("/docs/api/market/get-listings")).toBe(true);
		for (const href of [
			"/docs/api",
			"/docs/api/",
			"/docs/api#a",
			"/docs/help",
		]) {
			expect(isReferencePage(href)).toBe(false);
		}
	});

	test("is not loaded ahead of time", () => {
		expect(read("components/guide-link.tsx")).toContain(
			"prefetch ?? (isReferencePage(href) ? false : undefined)"
		);
	});
});

describe("links to the guides", () => {
	test("every link of the docs layout is a GuideLink", () => {
		expect(read("app/layout.tsx")).toContain(
			"<RootProvider components={{ Link: GuideLink }}>"
		);
	});

	test("the rail and the footer do not load a guide ahead of time", () => {
		for (const path of [
			"components/site-rail.tsx",
			"components/site-footer.tsx",
		]) {
			expect(read(path)).not.toContain('from "next/link"');
			expect(read(path)).toContain("guideAddress(");
		}
	});
});
