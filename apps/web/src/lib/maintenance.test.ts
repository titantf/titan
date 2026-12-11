/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
	maintenanceAction,
	maintenanceConfig,
	parseAllowList,
} from "./maintenance";

describe("maintenanceAction", () => {
	const on = { allowIps: "203.0.113.5, 2001:db8::1", enabled: true };

	test("off: everything passes", () => {
		expect(
			maintenanceAction({ enabled: false, ip: null, pathname: "/forum" })
		).toBe("pass");
	});

	test("on: pages render the maintenance screen, the API answers 503", () => {
		expect(
			maintenanceAction({ ...on, ip: "198.51.100.7", pathname: "/" })
		).toBe("page");
		expect(
			maintenanceAction({ ...on, ip: "198.51.100.7", pathname: "/forum/tags" })
		).toBe("page");
		expect(
			maintenanceAction({
				...on,
				ip: "198.51.100.7",
				pathname: "/api/market/buy",
			})
		).toBe("api");
		expect(
			maintenanceAction({ ...on, ip: null, pathname: "/api/auth/session" })
		).toBe("api");
	});

	test("on: the maintenance page itself is not rewritten again", () => {
		expect(
			maintenanceAction({ ...on, ip: null, pathname: "/maintenance" })
		).toBe("pass");
	});

	test("on: allow-listed staff IPs pass everywhere", () => {
		for (const ip of ["203.0.113.5", "2001:db8::1"]) {
			expect(maintenanceAction({ ...on, ip, pathname: "/" })).toBe("pass");
			expect(maintenanceAction({ ...on, ip, pathname: "/api/core/me" })).toBe(
				"pass"
			);
		}
	});

	test("an /api-prefixed page path is not mistaken for the API", () => {
		expect(maintenanceAction({ ...on, ip: null, pathname: "/apply" })).toBe(
			"page"
		);
	});
});

test("parseAllowList splits commas and whitespace", () => {
	expect([...parseAllowList(" 1.2.3.4,5.6.7.8  9.9.9.9 ,")]).toEqual([
		"1.2.3.4",
		"5.6.7.8",
		"9.9.9.9",
	]);
	expect(parseAllowList(undefined).size).toBe(0);
});

describe("maintenanceConfig (runtime environment, not the build)", () => {
	test("reads the switch and allow-list from the given environment", () => {
		expect(
			maintenanceConfig({
				MAINTENANCE_ALLOW_IPS: " 203.0.113.7 ",
				MAINTENANCE_MODE: "true",
			})
		).toEqual({ allowIps: "203.0.113.7", enabled: true });
		expect(maintenanceConfig({ MAINTENANCE_MODE: "1" }).enabled).toBe(true);
		expect(maintenanceConfig({ MAINTENANCE_MODE: "TRUE" }).enabled).toBe(true);
	});

	test("unset, empty or false is off", () => {
		expect(maintenanceConfig({})).toEqual({ allowIps: "", enabled: false });
		expect(maintenanceConfig({ MAINTENANCE_MODE: "" }).enabled).toBe(false);
		expect(maintenanceConfig({ MAINTENANCE_MODE: "false" }).enabled).toBe(
			false
		);
	});

	test("defaults to process.env at call time", () => {
		const before = process.env.MAINTENANCE_MODE;
		process.env.MAINTENANCE_MODE = "true";
		try {
			expect(maintenanceConfig().enabled).toBe(true);
		} finally {
			if (before === undefined) {
				delete process.env.MAINTENANCE_MODE;
			} else {
				process.env.MAINTENANCE_MODE = before;
			}
		}
	});
});

describe("maintenanceConfig with varlock's injected build values", () => {
	test("the value the process was started with wins over the injected one", () => {
		// process.env after varlock injected the build's `false`; the
		// container was started with MAINTENANCE_MODE=true.
		expect(
			maintenanceConfig(
				{ MAINTENANCE_ALLOW_IPS: "", MAINTENANCE_MODE: "false" },
				{ MAINTENANCE_ALLOW_IPS: "203.0.113.7", MAINTENANCE_MODE: "true" }
			)
		).toEqual({ allowIps: "203.0.113.7", enabled: true });
	});

	test("keys the process was not started with come from process.env", () => {
		expect(
			maintenanceConfig({ MAINTENANCE_MODE: "true" }, { PATH: "/bin" }).enabled
		).toBe(true);
	});
});

const MISSING_CONDITION = /missing:\s*\[/u;
const PREFETCH_503 = /maintenance === "page" && isRouterPrefetch\(request\)/u;

describe("proxy matcher", () => {
	test("Next's RSC prefetches are not excluded from the maintenance switch", () => {
		// security-maintenance-prefetch-bypass: a `missing: [next-router-prefetch]`
		// matcher let any request with that header skip proxy() and render the
		// live page (200, no CSP) during maintenance. Runtime check:
		// `bun run test:ops:maintenance`.
		const source = readFileSync(
			new URL("../proxy.ts", import.meta.url),
			"utf8"
		);
		const config = source.slice(source.indexOf("export const config"));
		expect(config).not.toMatch(MISSING_CONDITION);
		expect(source).toMatch(PREFETCH_503);
	});
});
