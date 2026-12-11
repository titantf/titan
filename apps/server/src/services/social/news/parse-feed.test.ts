// Feed documents to stored plain text (pure): the safe XML reader, RSS and
// Atom parsing, HTML stripping, dedupe keys and the schedule rules.
import { describe, expect, test } from "bun:test";

import { NEWS_EXCERPT_MAX, NEWS_FETCH_CAP } from "@hype/contracts/news-limits";

import { itemKeys, normaliseLink } from "./dedupe";
import type { FeedFetchError } from "./errors";
import { decodeBody, MAX_ITEMS, parseFeed } from "./parse-feed";
import { MAX_BACKOFF_MS, nextCheckAt, postBudget, utcDay } from "./schedule";
import { capText, feedTextToPlain, httpUrl } from "./text";
import { parseXml, XML_MAX_DEPTH, XmlError } from "./xml";

const FEED_URL = "https://news.example.com/feed.xml";

const rss = (
	items: string,
	channel = ""
) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Example News</title><link>https://news.example.com/</link>
<description>All the &lt;b&gt;news&lt;/b&gt;</description>${channel}${items}</channel></rss>`;

const item = (n: number, extra = "") =>
	`<item><title>Story ${n}</title><link>https://news.example.com/s/${n}</link><guid>id-${n}</guid><pubDate>Tue, 01 Dec 2026 0${n}:00:00 GMT</pubDate><description>Body ${n}</description>${extra}</item>`;

describe("parseXml", () => {
	test("refuses a document that declares entities (XXE, billion laughs)", () => {
		const xxe = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><r>&x;</r>`;
		const laughs = `<!DOCTYPE l [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><l>&b;</l>`;
		expect(() => parseXml(xxe)).toThrow(XmlError);
		expect(() => parseXml(laughs)).toThrow(XmlError);
	});

	test("leaves an unknown entity as written and never expands it", () => {
		const root = parseXml("<r>a &nbsp; &amp; &#x41; &#66; &#xD800;</r>");
		expect(root.text).toBe("a &nbsp; & A B ");
	});

	test("bounds depth and refuses broken documents", () => {
		const deep = `${"<a>".repeat(XML_MAX_DEPTH + 1)}${"</a>".repeat(XML_MAX_DEPTH + 1)}`;
		expect(() => parseXml(deep)).toThrow(XmlError);
		expect(() => parseXml("<a><b></a>")).toThrow(XmlError);
		expect(() => parseXml("<a/><b/>")).toThrow(XmlError);
		expect(() => parseXml("no markup")).toThrow(XmlError);
	});

	test("keeps CDATA verbatim and skips comments", () => {
		const root = parseXml("<r><!-- x --><![CDATA[<b>&amp;</b>]]></r>");
		expect(root.text).toBe("<b>&amp;</b>");
	});
});

describe("parseFeed", () => {
	test("reads RSS 2.0: title, link, guid, date, plain text", () => {
		const feed = parseFeed(rss(item(1) + item(2)), FEED_URL);
		expect(feed.title).toBe("Example News");
		expect(feed.about).toBe("All the news");
		expect(feed.siteUrl).toBe("https://news.example.com/");
		expect(feed.items).toHaveLength(2);
		expect(feed.items[0]).toEqual({
			excerpt: "Body 1",
			guid: "id-1",
			link: "https://news.example.com/s/1",
			publishedAt: new Date("2026-12-01T01:00:00Z"),
			title: "Story 1",
		});
	});

	test("reads Atom 1.0 with xhtml content and relative links", () => {
		const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom News</title>
<link href="https://atom.example.com/"/><logo>/logo.png</logo>
<entry><id>urn:1</id><title type="html">A &lt;b&gt;bold&lt;/b&gt; move</title>
<link rel="alternate" href="/posts/1"/><updated>2026-12-01T10:00:00Z</updated>
<content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Hello <b>world</b></p></div></content></entry></feed>`;
		const feed = parseFeed(atom, "https://atom.example.com/feed");
		expect(feed.imageUrl).toBe("https://atom.example.com/logo.png");
		expect(feed.items[0]?.link).toBe("https://atom.example.com/posts/1");
		expect(feed.items[0]?.title).toBe("A bold move");
		expect(feed.items[0]?.excerpt).toBe("Hello world");
	});

	test("strips scripts, styles, markup and hidden characters; drops unsafe links", () => {
		const evil = item(3, "").replace(
			"<description>Body 3</description>",
			"<description><![CDATA[<script>alert(1)</script><style>p{}</style><p onclick=x>Hi​ there‮</p><img src=x onerror=alert(1)>]]></description>"
		);
		const noLink =
			"<item><title>No link</title><link>javascript:alert(1)</link></item>";
		const feed = parseFeed(rss(evil + noLink), FEED_URL);
		expect(feed.items).toHaveLength(1);
		expect(feed.items[0]?.excerpt).toBe("Hi there");
		expect(feed.notes.join(" ")).toContain("Left out 1 item");
		expect(feed.notes.join(" ")).toContain("Removed HTML");
	});

	test("reads at most MAX_ITEMS items", () => {
		const many = Array.from({ length: MAX_ITEMS + 5 }, (_, i) =>
			item(i % 9)
		).join("");
		const feed = parseFeed(rss(many), FEED_URL);
		expect(feed.items).toHaveLength(MAX_ITEMS);
		expect(feed.notes.join(" ")).toContain(`newest ${MAX_ITEMS}`);
	});

	test("an HTML page or a broken document is NOT_A_FEED", () => {
		const code = (xml: string) => {
			try {
				parseFeed(xml, FEED_URL);
				return null;
			} catch (error) {
				return (error as FeedFetchError).code;
			}
		};
		expect(code("<html><body>Hi</body></html>")).toBe("NOT_A_FEED");
		expect(code("<rss><channel>")).toBe("NOT_A_FEED");
	});

	test("decodeBody honours the charset of the header or the prolog", () => {
		const latin = Buffer.from(
			'<?xml version="1.0" encoding="ISO-8859-1"?><r>caf\xe9</r>',
			"latin1"
		);
		expect(decodeBody(latin, "application/xml")).toContain("café");
		expect(decodeBody(Buffer.from("<r>é</r>"), "text/xml; charset=utf-8")).toBe(
			"<r>é</r>"
		);
	});
});

describe("text", () => {
	test("caps at a word boundary with an ellipsis", () => {
		const long = "word ".repeat(200);
		const out = feedTextToPlain(long, NEWS_EXCERPT_MAX);
		expect(out.cut).toBe(true);
		expect(out.text.length).toBeLessThanOrEqual(NEWS_EXCERPT_MAX);
		expect(out.text.endsWith("word…")).toBe(true);
		expect(capText("short", 10)).toEqual({ cut: false, text: "short" });
	});

	test("decodes entities once", () => {
		expect(feedTextToPlain("<p>&amp;lt;b&amp;gt;</p>", 100).text).toBe(
			"&lt;b&gt;"
		);
		expect(feedTextToPlain("Fish &amp; chips", 100).text).toBe("Fish & chips");
	});

	test("httpUrl keeps http(s) only, without credentials", () => {
		expect(httpUrl("/a", "https://x.example/b")).toBe("https://x.example/a");
		expect(httpUrl("data:text/html,hi")).toBeNull();
		expect(httpUrl("https://u:p@x.example/")).toBeNull();
	});
});

describe("dedupe keys", () => {
	test("one link, however it is spelt, is one key", () => {
		const a = normaliseLink(
			"https://News.Example.com/s/1/?utm_source=rss&b=2&a=1#top"
		);
		const b = normaliseLink("https://news.example.com/s/1?a=1&b=2");
		expect(a).toBe(b);
	});

	test("an item is known by its id and by its link", () => {
		const keys = itemKeys({ guid: "id-1", link: "https://x.example/1" });
		expect(keys).toHaveLength(2);
		expect(keys[0]?.startsWith("g:")).toBe(true);
		expect(itemKeys({ guid: " ", link: "https://x.example/1" })).toEqual([
			keys[1] as string,
		]);
	});
});

describe("schedule", () => {
	const now = new Date("2026-12-01T12:00:00Z");
	test("a good check waits one interval; failures back off, capped at a day", () => {
		const at = (failures: number, extra = {}) =>
			nextCheckAt({ failures, intervalMinutes: 30, now, ...extra }).getTime() -
			now.getTime();
		expect(at(0)).toBe(30 * 60_000);
		expect(at(1)).toBe(60 * 60_000);
		expect(at(3)).toBe(240 * 60_000);
		expect(at(20)).toBe(MAX_BACKOFF_MS);
		expect(at(1, { jitter: 0.99 })).toBeLessThanOrEqual(66 * 60_000);
		expect(at(1, { retryAfterSeconds: 7200 })).toBe(7_200_000);
	});

	test("the post budget is the smaller of the two caps", () => {
		expect(postBudget({ dailyCap: 6, postsToday: 0 })).toBe(NEWS_FETCH_CAP);
		expect(postBudget({ dailyCap: 6, postsToday: 5 })).toBe(1);
		expect(postBudget({ dailyCap: 6, postsToday: 9 })).toBe(0);
		expect(utcDay(now)).toBe("2026-12-01");
	});
});
