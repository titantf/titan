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

	test("a generated link to the old site address fails, a player's own does not", async () => {
		const old = `https://${["hype", "titan", "tf"].join(".")}`;
		const check = (body: string, headers: Record<string, string>) =>
			checkTarget("http://h", { kind: "page", path: "/x" }, (() =>
				Promise.resolve(
					new Response(body, { headers })
				)) as unknown as typeof fetch);
		const html = { "content-type": "text/html; charset=utf-8" };
		const xml = { "content-type": "application/rss+xml; charset=utf-8" };
		for (const [body, headers] of [
			[`<link rel="canonical" href="${old}/forum"/>`, html],
			[`<meta property="og:image" content="${old}/og.png"/>`, html],
			[`<script type="application/ld+json">{"url":"${old}"}</script>`, html],
			[`<url><loc>${old}/maps</loc></url>`, xml],
			[`<item><link>${old}/updates/1</link></item>`, xml],
			[
				`Allow: /\nSitemap: ${old}/sitemap.xml`,
				{ "content-type": "text/plain" },
			],
			["", { location: `${old}/login` }],
		] as const) {
			expect((await check(body, headers)).error, body).toBe(
				"links to the old site address"
			);
		}
		const post = `<link rel="canonical" href="https://titan.tf/"/><p><a href="${old}/u/1">mine</a></p>`;
		expect((await check(post, html)).ok).toBe(true);
	});
});
