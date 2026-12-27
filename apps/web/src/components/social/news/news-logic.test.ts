/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	displayHost,
	externalHref,
	groupNewsRuns,
	newsLinkProps,
	showsInFeed,
	sourceCount,
	storedPicture,
	trimExcerpt,
} from "@/components/social/news/news-logic";
import type { NewsPrefs } from "@/components/social/news/types";

const isNews = (entry: string) => entry.startsWith("n");
const shape = (entries: string[], min?: number) =>
	groupNewsRuns(entries, isNews, min).map((g) =>
		g.kind === "group" ? g.entries : g.entry
	);

describe("groupNewsRuns", () => {
	test("three news posts in a row become one group", () => {
		expect(shape(["p1", "n1", "n2", "n3", "p2"])).toEqual([
			"p1",
			["n1", "n2", "n3"],
			"p2",
		]);
	});

	test("two in a row stay single posts", () => {
		expect(shape(["n1", "n2", "p1", "n3"])).toEqual(["n1", "n2", "p1", "n3"]);
	});

	test("a player post between them breaks the run", () => {
		expect(shape(["n1", "n2", "p1", "n3", "n4"])).toEqual([
			"n1",
			"n2",
			"p1",
			"n3",
			"n4",
		]);
	});

	test("groups at the start and the end, order kept", () => {
		expect(shape(["n1", "n2", "n3", "p1", "n4", "n5", "n6", "n7"])).toEqual([
			["n1", "n2", "n3"],
			"p1",
			["n4", "n5", "n6", "n7"],
		]);
	});

	test("empty feed and a feed without news", () => {
		expect(shape([])).toEqual([]);
		expect(shape(["p1", "p2"])).toEqual(["p1", "p2"]);
	});

	test("the run length is a setting", () => {
		expect(shape(["n1", "n2"], 2)).toEqual([["n1", "n2"]]);
	});
});

describe("newsLinkProps", () => {
	test("a link of ours keeps the tab, any other opens a new one", () => {
		expect(newsLinkProps("https://titan.tf/updates")).toEqual({});
		expect(newsLinkProps("https://docs.titan.tf/")).toEqual({});
		expect(newsLinkProps("https://example.com/a")).toEqual({
			rel: "noopener noreferrer nofollow",
			target: "_blank",
		});
	});
});

describe("trimExcerpt", () => {
	test("short text comes back whole, spaces tidied", () => {
		expect(trimExcerpt("  Two\n lines\tof   text. ", 40)).toBe(
			"Two lines of text."
		);
	});

	test("cuts at a word boundary and adds an ellipsis", () => {
		expect(trimExcerpt("The payload cart rolls downhill", 14)).toBe(
			"The payload…"
		);
	});

	test("keeps the last word when the cut falls right after it", () => {
		expect(trimExcerpt("The payload cart rolls downhill", 11)).toBe(
			"The payload…"
		);
	});

	test("drops punctuation left at the cut", () => {
		expect(trimExcerpt("Servers are back, at last. Thanks all", 26)).toBe(
			"Servers are back, at last…"
		);
		expect(trimExcerpt("Servers are back, at last", 18)).toBe(
			"Servers are back…"
		);
	});

	test("one long word is cut inside the word", () => {
		expect(trimExcerpt("abcdefghijklmnop", 8)).toBe("abcdefgh…");
	});

	test("never returns more than max characters plus the ellipsis", () => {
		const long = "word ".repeat(100);
		expect(trimExcerpt(long).length).toBeLessThanOrEqual(181);
	});

	test("does not split an emoji pair", () => {
		expect(trimExcerpt("ab😀cd", 3)).toBe("ab…");
	});
});

describe("displayHost", () => {
	test("host without www, lower case", () => {
		expect(displayHost("https://www.Example.com/news/1?utm=x")).toBe(
			"example.com"
		);
		expect(displayHost("http://status.example.net")).toBe("status.example.net");
	});

	test("keeps a sub-domain that only starts like www", () => {
		expect(displayHost("https://wwwnews.example.org/a")).toBe(
			"wwwnews.example.org"
		);
	});

	test("null for what is not a web address", () => {
		expect(displayHost("javascript:alert(1)")).toBeNull();
		expect(displayHost("mailto:a@example.com")).toBeNull();
		expect(displayHost("not a url")).toBeNull();
		expect(displayHost("")).toBeNull();
	});
});

describe("externalHref", () => {
	test("http and https pass, the rest is null", () => {
		expect(externalHref("https://example.com/a b")).toBe(
			"https://example.com/a%20b"
		);
		expect(externalHref("javascript:alert(1)")).toBeNull();
		expect(externalHref("data:text/html,x")).toBeNull();
		expect(externalHref("/relative")).toBeNull();
	});
});

describe("storedPicture", () => {
	test("pictures on the site's storage or the site itself are drawn", () => {
		expect(storedPicture("https://media.titan.tf/news/a.webp")).toBe(
			"https://media.titan.tf/news/a.webp"
		);
		expect(storedPicture("/demo/banners/00.svg")).toBe("/demo/banners/00.svg");
	});

	test("a publisher's own address is never drawn", () => {
		expect(storedPicture("https://example.com/a.jpg")).toBeNull();
		expect(storedPicture("//example.com/a.jpg")).toBeNull();
		expect(storedPicture("http://media.titan.tf/a.jpg")).toBeNull();
		expect(
			storedPicture("https://media.titan.tf.example.com/a.jpg")
		).toBeNull();
		expect(storedPicture(null)).toBeNull();
	});
});

const bot = (id: string) => ({ id, name: id, picture: null, slug: id });
const news = (id: string) => ({ event: null, news: { bot: bot(id) } });
const player = { event: null, news: null };
const system = { event: { title: "Raid" }, news: null };
const prefs = (over: Partial<NewsPrefs> = {}): NewsPrefs => ({
	hideAll: false,
	muted: [],
	...over,
});

describe("showsInFeed", () => {
	test("the ranked feeds show all three kinds", () => {
		for (const scope of ["foryou", "trending"] as const) {
			for (const post of [player, system, news("a")]) {
				expect(showsInFeed(post, scope, prefs())).toBe(true);
			}
		}
	});

	test("Everything shows all three kinds", () => {
		for (const post of [news("a"), player, system]) {
			expect(showsInFeed(post, "all", prefs())).toBe(true);
		}
	});

	test("Players shows only what players wrote", () => {
		expect(showsInFeed(player, "users", prefs())).toBe(true);
		expect(showsInFeed(system, "users", prefs())).toBe(false);
		expect(showsInFeed(news("a"), "users", prefs())).toBe(false);
	});

	test("News shows only bot posts", () => {
		expect(showsInFeed(news("a"), "news", prefs())).toBe(true);
		expect(showsInFeed(player, "news", prefs())).toBe(false);
		expect(showsInFeed(system, "news", prefs())).toBe(false);
	});

	test("a muted bot is hidden in every scope, other bots stay", () => {
		const muted = prefs({ muted: [bot("a")] });
		expect(showsInFeed(news("a"), "all", muted)).toBe(false);
		expect(showsInFeed(news("a"), "news", muted)).toBe(false);
		expect(showsInFeed(news("b"), "all", muted)).toBe(true);
	});

	test("hide all news wins over the News scope", () => {
		const hidden = prefs({ hideAll: true });
		expect(showsInFeed(news("a"), "news", hidden)).toBe(false);
		expect(showsInFeed(player, "all", hidden)).toBe(true);
	});
});

describe("sourceCount", () => {
	test("counts each bot once", () => {
		expect(sourceCount([news("a"), news("b"), news("a")])).toBe(2);
	});
});
