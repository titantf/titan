import { describe, expect, test } from "bun:test";

import { AUTH_PLACEHOLDER, Crawler } from "../src/crawl";
import type { Timed, timedGet } from "../src/http";
import { verdictOf } from "../src/report";
import { LONG, page } from "./fixtures";

describe("crawler", () => {
	const answer = (status: number, body: string): Timed => ({
		body,
		contentType: "",
		status,
		totalMs: 12,
		ttfbMs: 5,
	});

	test("expands a page with a value read from the API, then times its main call", async () => {
		const asked: string[] = [];
		const get = ((url: string) => {
			asked.push(url);
			if (url.endsWith("/api/servers")) {
				// `id` is the legacy number; the page and API take `serverId`.
				return Promise.resolve(
					answer(200, '{"servers":[{"id":"1","serverId":"dm-1"}]}')
				);
			}
			if (url.endsWith("/api/servers/dm-1")) {
				return Promise.resolve(answer(200, '{"name":"x"}'));
			}
			return Promise.resolve(answer(200, page(LONG)));
		}) as typeof timedGet;
		const crawler = new Crawler(
			{
				apiPerSecond: 1000,
				base: "https://x.test/",
				seeds: {},
				timeoutMs: 1000,
				webPerSecond: 1000,
			},
			get
		);
		const result = await crawler.crawlPage({
			file: "",
			group: "site",
			mainApi: "/api/servers/{slug}",
			params: ["slug"],
			prodGated: false,
			route: "/servers/[slug]",
		});
		expect(asked).toEqual([
			"https://x.test/api/servers",
			"https://x.test/servers/dm-1",
			"https://x.test/api/servers/dm-1",
		]);
		expect(result).toMatchObject({
			apiStatus: 200,
			flags: [],
			status: 200,
			url: "/servers/dm-1",
		});
	});

	test("a signed-in-only kind is not read signed out", async () => {
		const get = (() => {
			throw new Error("no request expected");
		}) as unknown as typeof timedGet;
		const crawler = new Crawler(
			{
				apiPerSecond: 1000,
				base: "https://x.test",
				seeds: {},
				timeoutMs: 1000,
				webPerSecond: 1000,
			},
			get
		);
		const result = await crawler.crawlPage({
			file: "",
			group: "site",
			mainApi: null,
			params: ["number"],
			prodGated: false,
			route: "/tickets/[number]",
		});
		expect(result.notTested).toBe("no value for number");
		expect(verdictOf([], result.notTested)).toBe("NOT TESTED");
		expect(crawler.missing.get("ticketNumber")).toStartWith("signed in only");
	});

	const config = {
		apiPerSecond: 1000,
		base: "https://x.test",
		seeds: {},
		timeoutMs: 1000,
		webPerSecond: 1000,
	};

	test("API params: enum values, and a placeholder behind a session wall", async () => {
		const crawler = new Crawler(config, (() => {
			throw new Error("no request expected");
		}) as unknown as typeof timedGet);
		expect(
			await crawler.expandApi({
				area: "x",
				auth: [],
				enums: { kind: ["followers", "following"] },
				params: ["kind"],
				path: "/api/x/{kind}",
				undocumented: false,
			})
		).toBe("/api/x/followers");
		expect(
			await crawler.expandApi({
				area: "x",
				auth: ["session"],
				enums: {},
				params: ["id"],
				path: "/api/market/listings/{id}",
				undocumented: false,
			})
		).toBe(`/api/market/listings/${AUTH_PLACEHOLDER}`);
	});

	test("a switched-off page linked from the site fails as a live dead end", async () => {
		const off = JSON.stringify({ error: { code: "FEATURE_OFF" } });
		const get = ((url: string) => {
			if (url.endsWith("/sitemap.xml")) {
				return Promise.resolve(
					answer(
						200,
						"<urlset><url><loc>https://x.test/factions</loc></url></urlset>"
					)
				);
			}
			if (url.endsWith("/api/factions")) {
				return Promise.resolve(answer(503, off));
			}
			if (url.endsWith("/factions")) {
				return Promise.resolve(answer(404, page("Not found")));
			}
			return Promise.resolve(
				answer(200, page(`${LONG} <a href="/factions">F</a>`))
			);
		}) as typeof timedGet;
		const crawler = new Crawler(config, get);
		await crawler.readSitemap();
		const home = await crawler.crawlPage({
			file: "",
			group: "site",
			mainApi: null,
			params: [],
			prodGated: false,
			route: "/",
		});
		const factions = await crawler.crawlPage({
			file: "",
			group: "site",
			mainApi: "/api/factions",
			params: [],
			prodGated: false,
			route: "/factions",
		});
		expect(factions.flags).toEqual(["feature-off"]);
		crawler.markLinkedDeadEnds([home, factions]);
		expect(factions.linkedFrom).toEqual(["/", "sitemap.xml"]);
		expect(factions.flags).toEqual(["feature-off", "linked-off-feature"]);
		expect(verdictOf([...factions.flags, ...factions.apiFlags])).toBe("FAIL");
		expect(home.linkedFrom).toBeUndefined();
	});

	test("a live link into a staff page fails it, an unlinked one is by design", async () => {
		const get = ((url: string) => {
			if (url.endsWith("/sitemap.xml")) {
				return Promise.resolve(answer(404, ""));
			}
			if (url.endsWith("/blog/new") || url.endsWith("/forum/tags")) {
				return Promise.resolve(answer(404, page("Not found")));
			}
			return Promise.resolve(
				answer(200, page(`${LONG} <a href="/blog/new">New post</a>`))
			);
		}) as typeof timedGet;
		const crawler = new Crawler(config, get);
		await crawler.readSitemap();
		const staffPage = (route: string) => ({
			file: "",
			gate: { kind: "staff" as const, line: "x" },
			group: "site",
			mainApi: null,
			params: [],
			prodGated: false,
			route,
		});
		const blog = await crawler.crawlPage({
			file: "",
			group: "site",
			mainApi: null,
			params: [],
			prodGated: false,
			route: "/blog",
		});
		const editor = await crawler.crawlPage(staffPage("/blog/new"));
		const tags = await crawler.crawlPage(staffPage("/forum/tags"));
		crawler.markLinkedDeadEnds([blog, editor, tags]);
		expect(editor.flags).toEqual(["staff-404", "linked-gated-page"]);
		expect(verdictOf(editor.flags)).toBe("FAIL");
		expect(tags.flags).toEqual(["staff-404"]);
		expect(verdictOf(tags.flags)).toBe("ok");
	});
});
