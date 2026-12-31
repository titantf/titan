import { describe, expect, test } from "bun:test";

import { wantedOf } from "@/components/site/wanted-url";

import { filterHref, memoryOf, pageNumber } from "./filter-memory";

describe("memoryOf", () => {
	test("keeps the sort and filters, not the search, person, tab or page", () => {
		const { choices, linkedBy } = memoryOf("/admin/forum", {
			author: "",
			page: "1",
			q: "",
			sort: "newest",
			state: "",
			tab: "threads",
		});
		expect(choices).toEqual({ sort: "newest", state: "" });
		expect(linkedBy).toEqual(["author", "q"]);
	});

	test("keeps the filter of one of several lists, not its search or page", () => {
		const { choices, linkedBy } = memoryOf("/admin/commerce", {
			"voucher-page": "1",
			"voucher-q": "",
			"voucher-show": "all",
		});
		expect(choices).toEqual({ "voucher-show": "all" });
		expect(linkedBy).toEqual(["voucher-page", "voucher-q"]);
	});

	test("a link to one entry of the staff activity is not kept", () => {
		const { choices, linkedBy } = memoryOf("/admin", {
			activity: "",
			entry: "",
		});
		expect(choices).toEqual({ activity: "" });
		expect(linkedBy).toEqual(["entry"]);
	});

	test("one name for every record's page, one per list on a page", () => {
		const list = { q: "", sort: "" };
		const one = memoryOf("/staff/76561198000000001", list).name;
		expect(one).toBe("staff-id-sort");
		expect(memoryOf("/staff/76561198000000002", list).name).toBe(one);
		expect(memoryOf("/admin/metal", { msort: "" }).name).not.toBe(
			memoryOf("/admin/metal", list).name
		);
	});
});

describe("filterHref", () => {
	const url = (path: string) => new URL(path, "https://titan.tf");
	const defaults = { page: "1", q: "", sort: "seen", staff: "" };

	test("a filter picked before the search is loaded keeps the search", () => {
		const shown = url("/admin/users?staff=1&page=5");
		const to = filterHref(shown, { q: "ada" }, defaults);
		expect(to).toBe("/admin/users?staff=1&q=ada");
		const wanted = wantedOf({ from: "/admin/users?staff=1&page=5", to }, shown);
		expect(filterHref(wanted, { sort: "name" }, defaults)).toBe(
			"/admin/users?staff=1&q=ada&sort=name"
		);
	});

	test("defaults and empty values leave the address", () => {
		expect(
			filterHref(
				url("/admin/users?q=ada&sort=name&staff=1"),
				{ q: "", sort: "seen", staff: undefined },
				defaults
			)
		).toBe("/admin/users");
	});

	test("a page is kept only when it is what changes", () => {
		const shown = url("/admin/tournaments?q=cup&page=2");
		expect(filterHref(shown, { page: "3" }, defaults)).toBe(
			"/admin/tournaments?q=cup&page=3"
		);
		expect(filterHref(shown, { q: "cups" }, defaults)).toBe(
			"/admin/tournaments?q=cups"
		);
	});
});

test("pageNumber reads a page and falls back to the first", () => {
	expect(pageNumber("3")).toBe(3);
	for (const text of ["", "0", "-2", "1.5", "two"]) {
		expect(pageNumber(text)).toBe(1);
	}
});
