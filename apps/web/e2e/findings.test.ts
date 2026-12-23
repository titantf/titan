import { describe, expect, test } from "bun:test";

import {
	type CrawlVisit,
	causesOf,
	findingLines,
	groupFindings,
} from "./findings";

const visit = (
	pattern: string,
	extra: Partial<CrawlVisit> = {}
): CrawlVisit => ({
	outcome: "ok",
	pattern,
	role: "admin",
	status: 200,
	statusOk: true,
	theme: "light",
	viewport: "1440",
	...extra,
});

describe("causesOf", () => {
	test("a clean visit has none", () => {
		expect(causesOf(visit("/"))).toEqual([]);
	});

	test("leaves out what the crawl expects and the console's copy of a failed request", () => {
		expect(
			causesOf(
				visit("/", {
					consoleErrors: [
						{ expected: true, text: "known" },
						{ text: "Failed to load resource: the server responded with 404" },
					],
					requests: [
						{ expected: true, method: "GET", status: 429, url: "/api/live" },
					],
				})
			)
		).toEqual([]);
	});

	test("drops ids and queries, so the same request on two pages is one cause", () => {
		const ask = (id: string) =>
			causesOf(
				visit("/", {
					requests: [
						{
							method: "GET",
							status: 404,
							url: `http://localhost:3101/api/worn-look/players/${id}?a=${id}`,
						},
					],
				})
			);
		expect(ask("76561198000000001")).toEqual(ask("76561198000000002"));
		expect(ask("76561198000000001")[0]).toContain("/api/worn-look/players/N");
	});

	test("names every kind of finding", () => {
		const causes = causesOf(
			visit("/", {
				axe: [{ id: "color-contrast", targets: [".a", ".b"] }],
				axeError: "timeout",
				clsShifts: [{ sources: ["DIV.card"] }],
				consoleErrors: [{ text: "TypeError: x" }],
				hydration: [{ text: "did not match" }],
				outcome: "error",
				overflow: { offenders: [{ selector: "table.wide" }] },
				requests: [
					{
						failure: "net::ERR_FAILED",
						method: "GET",
						status: 0,
						url: "https://a.example/x",
					},
				],
				serverRender: [{ text: "React #419" }],
				softNotFound: true,
				status: 500,
				statusOk: false,
			})
		);
		expect(causes).toEqual([
			"page: 500 error",
			"page: not-found screen served with 500",
			"overflow: table.wide",
			"layout shift: DIV.card",
			"axe did not run: timeout",
			"axe color-contrast: .a",
			"axe color-contrast: .b",
			"request: net::ERR_FAILED GET https://a.example/x",
			"console: TypeError: x",
			"hydration: did not match",
			"server render: React #419",
		]);
	});
});

describe("groupFindings", () => {
	const frame = { axe: [{ id: "color-contrast", targets: ["header a"] }] };

	test("puts the cause on the most pages first and counts a page once", () => {
		const groups = groupFindings([
			visit("/b", { ...frame, consoleErrors: [{ text: "boom" }] }),
			visit("/a", { axe: [...frame.axe, ...frame.axe] }),
			visit("/a", { ...frame, role: "user" }),
		]);
		expect(groups).toEqual([
			{
				cause: "axe color-contrast: header a",
				projects: ["admin-light-1440", "user-light-1440"],
				routes: ["/a", "/b"],
				visits: 3,
			},
			{
				cause: "console: boom",
				projects: ["admin-light-1440"],
				routes: ["/b"],
				visits: 1,
			},
		]);
	});

	test("prints the first routes and how many more there are", () => {
		const routes = ["/a", "/b", "/c", "/d", "/e", "/f", "/g", "/h"];
		const [line] = findingLines(
			groupFindings(routes.map((route) => visit(route, frame)))
		);
		expect(line).toBe(
			"8x axe color-contrast: header a [admin-light-1440] /a /b /c /d /e /f +2 more"
		);
	});
});
