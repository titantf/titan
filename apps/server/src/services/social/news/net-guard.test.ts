// The SSRF guard of the news fetcher (pure, no network): which addresses an
// outside fetch may reach, and which URLs it may request at all.
import { describe, expect, test } from "bun:test";

import { FeedFetchError } from "./errors";
import {
	isPublicAddress,
	parseFetchUrl,
	parseHttpAddress,
	parseV6,
} from "./net-guard";

const codeOf = (fn: () => unknown): string | null => {
	try {
		fn();
		return null;
	} catch (error) {
		return error instanceof FeedFetchError ? error.code : "OTHER";
	}
};

describe("isPublicAddress", () => {
	test.each([
		"0.0.0.0",
		"10.1.2.3",
		"100.64.0.1",
		"127.0.0.1",
		"169.254.169.254",
		"172.16.0.1",
		"172.31.255.255",
		"192.0.0.8",
		"192.0.2.1",
		"192.88.99.1",
		"192.168.1.1",
		"198.18.0.1",
		"198.51.100.1",
		"203.0.113.9",
		"224.0.0.1",
		"255.255.255.255",
		"::",
		"::1",
		"fc00::1",
		"fd12:3456::1",
		"fe80::1",
		"ff02::1",
		"::ffff:127.0.0.1",
		"::ffff:10.0.0.1",
		"64:ff9b::a9fe:a9fe",
		"2001:db8::1",
		"2001::1",
		"2002:7f00:1::1",
		"fe80::1%eth0",
		"[::1]",
		"localhost",
		"not an ip",
		"1.2.3",
		"01.2.3.4.5",
	])("%s is not public", (ip) => {
		expect(isPublicAddress(ip)).toBe(false);
	});

	test.each([
		"1.1.1.1",
		"8.8.8.8",
		"172.32.0.1",
		"100.128.0.1",
		"2606:4700:4700::1111",
		"::ffff:8.8.8.8",
		"[2a00:1450:4001::200e]",
	])("%s is public", (ip) => {
		expect(isPublicAddress(ip)).toBe(true);
	});
});

describe("parseV6", () => {
	test("expands :: and a dotted tail", () => {
		expect(parseV6("::ffff:1.2.3.4")).toEqual([
			0, 0, 0, 0, 0, 0xff_ff, 0x01_02, 0x03_04,
		]);
		expect(parseV6("1::")).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
	});
	test("refuses malformed input", () => {
		expect(parseV6("1:2:3")).toBeNull();
		expect(parseV6("1::2::3")).toBeNull();
		expect(parseV6("12345::")).toBeNull();
	});
});

describe("parseFetchUrl", () => {
	test("a public https address passes", () => {
		expect(parseFetchUrl("https://example.com/feed.xml").href).toBe(
			"https://example.com/feed.xml"
		);
		expect(parseFetchUrl("https://example.com:443/rss").port).toBe("");
	});

	test.each([
		["http://example.com/feed", "BAD_ADDRESS"],
		["ftp://example.com/feed", "BAD_ADDRESS"],
		["file:///etc/passwd", "BAD_ADDRESS"],
		["gopher://example.com/", "BAD_ADDRESS"],
		["javascript:alert(1)", "BAD_ADDRESS"],
		["not a url", "BAD_ADDRESS"],
		["https://user:pass@example.com/feed", "BAD_ADDRESS"],
		["https://example.com:8443/feed", "BAD_ADDRESS"],
		["https://example.com:22/feed", "BAD_ADDRESS"],
		["https://titan.tf/api/social/rss/activity", "BAD_ADDRESS"],
		["https://media.titan.tf/x.xml", "BAD_ADDRESS"],
		["https://WWW.TITAN.TF./rss", "BAD_ADDRESS"],
		["https://127.0.0.1/feed", "PRIVATE_ADDRESS"],
		["https://[::1]/feed", "PRIVATE_ADDRESS"],
		["https://169.254.169.254/latest/meta-data", "PRIVATE_ADDRESS"],
		["https://0x7f000001/feed", "PRIVATE_ADDRESS"],
		["https://2130706433/feed", "PRIVATE_ADDRESS"],
		["https://[::ffff:7f00:1]/feed", "PRIVATE_ADDRESS"],
	])("%s is refused (%s)", (url, code) => {
		expect(codeOf(() => parseFetchUrl(url))).toBe(code);
	});

	test("a relative redirect resolves against the current address", () => {
		expect(parseHttpAddress("/next", "https://example.com/a/b").href).toBe(
			"https://example.com/next"
		);
	});

	test("an http redirect target parses but may not be fetched", () => {
		expect(parseHttpAddress("http://example.com/").protocol).toBe("http:");
		expect(codeOf(() => parseFetchUrl("http://example.com/"))).toBe(
			"BAD_ADDRESS"
		);
	});
});
