// The e2e run's log audit (scripts/log-audit.ts) must flag what production
// redaction is supposed to remove, and stay quiet on redacted output.
import { describe, expect, test } from "bun:test";

import { auditFailures, auditLines } from "../log-audit";

const line = (event: Record<string, unknown>) => JSON.stringify(event);

describe("log audit", () => {
	test("flags raw IPv6, emails, query secrets and long request ids", () => {
		const report = auditLines([
			line({
				method: "GET",
				path: "/api/x",
				requestId: "x".repeat(80),
				session: { ipAddress: "2001:db8:85a3::8a2e:370:7334" },
				tradeUrl: "https://s/?partner=1&token=e2eDemo",
				user: { email: "steam@example.com" },
			}),
		]);
		expect(auditFailures(report).sort()).toEqual([
			"long-request-ids",
			"pii:ipv6",
			"pii:query-key",
			"pii:raw-email",
		]);
	});

	test("redacted events pass; mutations without context are listed", () => {
		const report = auditLines([
			"not json",
			line({
				ip: "2001:db8:85a3::/48",
				method: "POST",
				path: "/api/market/listings/66aa66aa66aa66aa66aa66aa/buy",
				requestId: "web-12345678",
				route: "/api/market/listings/:id/buy",
				tradeUrl: "https://s/?partner=1&token=[REDACTED]",
				user: { id: "u1", role: "user" },
				when: "2026-10-25T05:54:08.000Z",
			}),
			line({
				economy: [{ action: "shop.purchase" }],
				method: "POST",
				path: "/api/shop/buy",
			}),
			line({
				method: "POST",
				path: "/api/market/listings/66aa66aa66aa66aa66aa66bb/buy",
				route: "/api/market/listings/:id/buy",
				user: { id: "u1", role: "user" },
			}),
		]);
		expect(auditFailures(report)).toEqual([]);
		expect(report.events).toBe(3);
		expect(report.bareMutations).toEqual({
			"POST /api/market/listings/:id/buy": 1,
		});
	});
});
