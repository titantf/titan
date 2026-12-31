/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	isPageChange,
	type LeavingEvent,
	leavesPage,
	NAVIGATE_EVENT,
} from "./navigation-watch";

const HERE = "https://titan.tf/market?sort=new";
const LONG_AGO = 60_000;

describe("which page changes of the router show that they load", () => {
	const shows = (
		type: "push" | "replace" | "traverse",
		url: string,
		sinceTap = LONG_AGO
	) => isPageChange({ type, url }, HERE, sinceTap);

	test("another page, however it is opened", () => {
		expect(shows("push", "/shop", 0)).toBe(true);
		expect(shows("push", "/shop")).toBe(true);
		expect(shows("replace", "/shop")).toBe(true);
		expect(shows("traverse", "https://titan.tf/shop")).toBe(true);
	});

	test("the same list with another filter or page", () => {
		expect(shows("push", "/market?sort=old", 0)).toBe(true);
		expect(shows("traverse", "https://titan.tf/market")).toBe(true);
	});

	test("an address that follows the page only after a tap", () => {
		expect(shows("replace", "/market?sort=old", 20)).toBe(true);
		expect(shows("replace", "/market?sort=old")).toBe(false);
	});

	test("not a jump on the page or a window that closed", () => {
		expect(shows("push", "/market?sort=new#prices", 0)).toBe(false);
		expect(shows("traverse", HERE)).toBe(false);
		expect(shows("replace", HERE, 0)).toBe(false);
	});

	test("the open page tapped again", () => {
		expect(shows("push", HERE, 0)).toBe(true);
	});
});

describe("which loads of the browser itself show", () => {
	const leaving = (url: string, more: Partial<LeavingEvent> = {}) =>
		leavesPage({
			destination: { sameDocument: false, url },
			downloadRequest: null,
			hashChange: false,
			...more,
		});

	test("another page of any site", () => {
		expect(leaving("https://steamcommunity.com/openid/login?x=1.png")).toBe(
			true
		);
		expect(leaving("https://titan.tf/shop")).toBe(true);
	});

	test("not what leaves the page where it is", () => {
		expect(leaving("steam://connect/example")).toBe(false);
		expect(leaving("https://titan.tf/api/events/1.ics")).toBe(false);
		expect(leaving("https://downloads.titan.tf/a/b_amd64.AppImage")).toBe(
			false
		);
		expect(leaving("https://titan.tf/shop", { downloadRequest: "" })).toBe(
			false
		);
		expect(leaving("https://titan.tf/market#b", { hashChange: true })).toBe(
			false
		);
		const url = "https://titan.tf/shop";
		expect(leaving(url, { destination: { sameDocument: true, url } })).toBe(
			false
		);
	});
});

test("the 3D figures wait for the mark that is set here", () => {
	const read = (path: string) =>
		readFileSync(join(import.meta.dir, path), "utf8");
	expect(read("../../../../packages/tf-stage/src/leaving.ts")).toContain(
		'"data-leaving"'
	);
	expect(read("navigation-watch.ts")).toContain("root.dataset.leaving = ");
});

test("the browser entry sends the event that is listened to", () => {
	const entry = readFileSync(
		join(import.meta.dir, "../instrumentation-client.ts"),
		"utf8"
	);
	expect(entry).toContain(`"${NAVIGATE_EVENT}"`);
	expect(entry).toContain("export function onRouterTransitionStart(");
});
