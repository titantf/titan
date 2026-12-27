import { describe, expect, test } from "bun:test";
import { PING_HOST_SUFFIX } from "@hype/contracts/servers-limits";

import { PING_CONNECT_SOURCES } from "@/lib/csp";

import { gradeInfo, gradePing, summarisePing } from "@/lib/ping/grade";
import {
	REGION_PING_POINTS,
	regionPingOrigins,
	regionPingPoint,
} from "@/lib/ping/regions";

describe("gradePing", () => {
	test("bands a player knows from the scoreboard", () => {
		expect(gradePing(9)).toBe("great");
		expect(gradePing(50)).toBe("great");
		expect(gradePing(51)).toBe("good");
		expect(gradePing(100)).toBe("good");
		expect(gradePing(160)).toBe("fair");
		expect(gradePing(161)).toBe("high");
		expect(gradePing(900)).toBe("high");
	});

	test("a better grade lights more bars", () => {
		const bars = (["great", "good", "fair", "high"] as const).map(
			(g) => gradeInfo(g).bars
		);
		expect(bars).toEqual([4, 3, 2, 1]);
	});
});

describe("summarisePing", () => {
	test("the middle try is the reading: one slow or lucky try moves nothing", () => {
		expect(summarisePing([14.2, 9.4, 31, 9.6, 10.1])).toEqual({
			jitter: 12,
			ms: 10,
			samples: 5,
		});
	});

	test("an even count reads between the two middle tries", () => {
		expect(summarisePing([20, 40, 10, 30])).toMatchObject({ ms: 25 });
	});

	test("never reads 0 ms, and one try has no jitter", () => {
		expect(summarisePing([0.2])).toEqual({ jitter: 0, ms: 1, samples: 1 });
	});

	test("no answer, no reading", () => {
		expect(summarisePing([])).toBeNull();
		expect(summarisePing([Number.NaN, -1])).toBeNull();
	});
});

describe("ping points and the security policy", () => {
	test("the page may call exactly the hosts the shared rule accepts", () => {
		expect(PING_CONNECT_SOURCES).toEqual([
			`https://*${PING_HOST_SUFFIX}`,
			...regionPingOrigins().sort(),
		]);
	});

	test("region ping points are https files, one per server region", () => {
		for (const point of Object.values(REGION_PING_POINTS)) {
			expect(new URL(point.target).protocol).toBe("https:");
			expect(point.place.length).toBeGreaterThan(0);
		}
		expect(regionPingPoint("hk")?.target).toBe(REGION_PING_POINTS.HK.target);
		expect(regionPingPoint("XX")).toBeNull();
		expect(regionPingPoint("")).toBeNull();
	});
});
