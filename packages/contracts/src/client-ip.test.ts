import { describe, expect, test } from "bun:test";
import { rateLimitSubjectIp, resolveClientIp } from "./client-ip";

describe("rateLimitSubjectIp", () => {
	test("keeps IPv4 as is", () => {
		expect(rateLimitSubjectIp("203.0.113.7")).toBe("203.0.113.7");
	});

	test("buckets every address of one IPv6 /64 together", () => {
		const subjects = new Set(
			[
				"2001:db8:1:2::1",
				"2001:db8:1:2:ffff:ffff:ffff:ffff",
				"2001:0DB8:0001:0002:1234:5678:9abc:def0",
				"2001:db8:1:2:0:0:0:7",
			].map((ip) => rateLimitSubjectIp(ip))
		);
		expect([...subjects]).toEqual(["2001:db8:1:2::/64"]);
		expect(rateLimitSubjectIp("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
	});

	test("a /56 bucket spans 256 /64s", () => {
		expect(rateLimitSubjectIp("2001:db8:1:2ff::1", 56)).toBe(
			"2001:db8:1:200::/56"
		);
		expect(rateLimitSubjectIp("2001:db8:1:200::1", 56)).toBe(
			"2001:db8:1:200::/56"
		);
	});

	test("a /48 bucket spans 65536 /64s, and IPv4 stays one address", () => {
		expect(rateLimitSubjectIp("2001:db8:1:ffff::1", 48)).toBe(
			"2001:db8:1:0::/48"
		);
		expect(rateLimitSubjectIp("2001:db8:1::1", 48)).toBe("2001:db8:1:0::/48");
		expect(rateLimitSubjectIp("2001:db8:2::1", 48)).toBe("2001:db8:2:0::/48");
		expect(rateLimitSubjectIp("203.0.113.7", 48)).toBe("203.0.113.7");
	});

	test("compressed forms and embedded IPv4", () => {
		expect(rateLimitSubjectIp("::1")).toBe("0:0:0:0::/64");
		expect(rateLimitSubjectIp("fe80::")).toBe("fe80:0:0:0::/64");
		expect(rateLimitSubjectIp("::ffff:198.51.100.4")).toBe("198.51.100.4");
		expect(rateLimitSubjectIp("::ffff:c633:6404")).toBe("198.51.100.4");
		expect(rateLimitSubjectIp("64:ff9b::198.51.100.4")).toBe(
			"64:ff9b:0:0::/64"
		);
	});

	test("unparseable input is returned unchanged", () => {
		for (const bad of [
			"unknown",
			"1::2::3",
			"1:2:3",
			"12345::",
			"::1.2.3.999",
		]) {
			expect(rateLimitSubjectIp(bad)).toBe(bad);
		}
	});

	test("composes with resolveClientIp", () => {
		const headers = new Headers({ "x-forwarded-for": "2001:db8::abcd" });
		const ip = resolveClientIp(headers, null) ?? "";
		expect(rateLimitSubjectIp(ip)).toBe("2001:db8:0:0::/64");
	});
});
