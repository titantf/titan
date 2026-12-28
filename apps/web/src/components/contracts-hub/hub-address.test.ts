/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { openingStep } from "./hub-address";
import { DEFAULT_VIEW, viewOf } from "./hub-url";

const read = (file: string) =>
	readFileSync(new URL(file, import.meta.url), "utf8");

const MARKET = "/contracts/market";
const searched = viewOf({ q: "medic" });
const at = (over: Partial<Parameters<typeof openingStep>[0]>) =>
	openingStep({
		marked: false,
		pathname: MARKET,
		search: "",
		tab: "market",
		view: DEFAULT_VIEW,
		...over,
	});

describe("the address of a Contracts tab", () => {
	test("is written without asking the server for the page again (#1459)", () => {
		expect(read("./hub-address.ts")).toContain("window.history.replaceState(");
		const page = read("./contracts-hub-page.tsx");
		expect(page).not.toContain("useRouter");
		expect(page).toContain("useHubAddress(");
	});

	test("a bare /contracts gets the address of the tab it opened", () => {
		expect(at({ pathname: "/contracts" })).toEqual({ href: MARKET });
		expect(
			at({ pathname: "/contracts", tab: "elite", view: searched })
		).toEqual({ href: "/contracts/elite?q=medic" });
		// A bare tab with a saved view shows it; one without stays as it is.
		expect(at({ view: searched })).toEqual({ href: `${MARKET}?q=medic` });
		expect(at({})).toEqual({});
	});

	test("Back shows the view of the address, not of the first visit", () => {
		expect(at({ marked: true, search: "?q=medic" })).toEqual({
			view: searched,
		});
		// Its filters were taken off before the visit went on.
		expect(at({ marked: true, view: searched })).toEqual({
			view: DEFAULT_VIEW,
		});
		expect(at({ search: "?q=medic", view: searched })).toEqual({});
	});

	test("an address that says nothing about the view changes nothing", () => {
		expect(at({ search: "?ref=mail", view: searched })).toEqual({});
	});

	test("the address of another tab is left alone (#1336)", () => {
		for (const search of ["", "?q=medic"]) {
			expect(at({ marked: true, pathname: "/contracts/side", search })).toEqual(
				{}
			);
		}
	});
});
