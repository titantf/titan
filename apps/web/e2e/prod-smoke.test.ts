/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { checkTarget, smokeTargets } from "./prod-smoke";

describe("prod-smoke", () => {
	test("targets: static signed-out pages + probes, never /admin or dynamic routes", () => {
		const targets = smokeTargets();
		const paths = targets.map((t) => t.path);
		expect(paths).toContain("/healthz");
		expect(paths).toContain("/");
		expect(paths).toContain("/terms");
		expect(paths.some((p) => p.startsWith("/admin"))).toBe(false);
		expect(paths.some((p) => p.includes("["))).toBe(false);
		expect(targets.length).toBeGreaterThan(30);
	});

	test("5xx, error boundaries and failing probes fail; 200/3xx/404 pages pass", async () => {
		const fake = (status: number, html = "") =>
			(() =>
				Promise.resolve(
					new Response(html, {
						headers: { "content-type": "text/html" },
						status,
					})
				)) as unknown as typeof fetch;
		const page = { kind: "page" as const, path: "/x" };
		expect((await checkTarget("http://h", page, fake(200))).ok).toBe(true);
		expect((await checkTarget("http://h", page, fake(307))).ok).toBe(true);
		expect((await checkTarget("http://h", page, fake(502))).ok).toBe(false);
		expect(
			(
				await checkTarget(
					"http://h",
					page,
					fake(200, '<div data-error-boundary="site">')
				)
			).ok
		).toBe(false);
		// The not-found screen in a page's RSC payload is not a rendered boundary.
		expect(
			(
				await checkTarget(
					"http://h",
					page,
					fake(
						200,
						'<script>{\\"data-error-boundary\\":\\"$undefined\\"}</script>'
					)
				)
			).ok
		).toBe(true);
		expect(
			(
				await checkTarget(
					"http://h",
					{ kind: "probe", path: "/readyz" },
					fake(503)
				)
			).ok
		).toBe(false);
	});
});
