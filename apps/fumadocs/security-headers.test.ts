/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import config from "./next.config.mjs";
import { securityHeaderRules } from "./security-headers.mjs";

const names = (production: boolean) =>
	securityHeaderRules({ production }).flatMap((rule) =>
		rule.headers.map((h) => h.key)
	);

describe("docs security headers", () => {
	test("every response refuses framing and sniffing", () => {
		const rules = securityHeaderRules({ production: false });
		expect(rules.map((rule) => rule.source)).toEqual(["/:path*"]);
		const headers = new Map(
			rules.flatMap((rule) => rule.headers.map((h) => [h.key, h.value]))
		);
		expect(headers.get("X-Frame-Options")).toBe("DENY");
		expect(headers.get("Content-Security-Policy")).toContain(
			"frame-ancestors 'none'"
		);
		expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
		expect(headers.has("Referrer-Policy")).toBe(true);
		expect(headers.has("Permissions-Policy")).toBe(true);
	});

	test("HSTS only in production", () => {
		expect(names(false)).not.toContain("Strict-Transport-Security");
		expect(names(true)).toContain("Strict-Transport-Security");
	});

	test("next.config wires the headers and drops X-Powered-By", async () => {
		expect(config.poweredByHeader).toBe(false);
		const rules = await config.headers?.();
		expect(rules?.[0]?.headers.map((h) => h.key)).toContain("X-Frame-Options");
	});
});
