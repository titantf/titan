import { describe, expect, test } from "bun:test";
import { PING_HOST_SUFFIX } from "@hype/contracts/servers-limits";

import { PING_CONNECT_SOURCES } from "@/lib/csp";

import { gradeInfo, gradePing, summarisePing } from "./grade";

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
	test("the fastest try is the reading: delay only ever adds", () => {
		expect(summarisePing([14.2, 9.4, 31, 9.6, 10.1])).toEqual({
			jitter: 12,
			ms: 9,
			samples: 5,
		});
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
		expect(PING_CONNECT_SOURCES).toEqual([`https://*${PING_HOST_SUFFIX}`]);
	});
});
