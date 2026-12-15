import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";

import { keepPageCsp } from "./page-csp";

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";
const PAGE_PATH = "/page";
const API_CSP = "default-src 'none'; frame-ancestors 'none'";

function testApp() {
	const app = new Hono();
	app.use(
		"*",
		keepPageCsp(
			secureHeaders({
				contentSecurityPolicy: {
					defaultSrc: ["'none'"],
					frameAncestors: ["'none'"],
				},
			}),
			{ csp: PAGE_CSP, path: PAGE_PATH }
		)
	);
	const html = (policy: string) =>
		new Response("<p>hi</p>", {
			headers: {
				"content-security-policy": policy,
				"content-type": "text/html; charset=utf-8",
			},
		});
	app.get(PAGE_PATH, (c) =>
		c.req.query("other") ? html("default-src *") : html(PAGE_CSP)
	);
	app.get("/elsewhere", () => html(PAGE_CSP));
	app.get("/json", (c) => c.json({ ok: true }));
	return app;
}

const csp = (res: Response) => res.headers.get("content-security-policy");

describe("keepPageCsp", () => {
	test("the page keeps its own policy", async () => {
		const res = await testApp().request(PAGE_PATH);
		expect(csp(res)).toBe(PAGE_CSP);
		// The other security headers are still the middleware's.
		expect(res.headers.get("x-content-type-options")).toBe("nosniff");
		expect(res.headers.get("referrer-policy")).toBe("no-referrer");
	});

	test("another policy on the page's path is replaced", async () => {
		const res = await testApp().request(`${PAGE_PATH}?other=1`);
		expect(csp(res)).toBe(API_CSP);
	});

	test("the page's policy on another path is replaced", async () => {
		const res = await testApp().request("/elsewhere");
		expect(csp(res)).toBe(API_CSP);
	});

	test("every other response keeps the API's policy", async () => {
		const app = testApp();
		expect(csp(await app.request("/json"))).toBe(API_CSP);
		expect(csp(await app.request("/missing"))).toBe(API_CSP);
	});
});
