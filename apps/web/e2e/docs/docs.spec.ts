// Docs site (apps/fumadocs) runtime checks, light + dark projects:
// - every guide and developer page, and one in API_SAMPLE of the generated API
//   pages (one template), renders with no console errors, no failed requests
//   (the favicon included) and no serious/critical axe violations (code-block
//   colour contrast included);
// - favicon, robots.txt and sitemap.xml are served;
// - every page in the sitemap answers 200, and internal /docs links and their #anchors resolve;
// - search ranks the page a query names first;
// - the Markdown exports (/docs/<page>.md, /llms-full.txt) carry no raw MDX
//   components and link the main site absolutely.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

/** Main-site origin the docs were built with (NEXT_PUBLIC_SITE_URL). */
const SITE_URL = (
	process.env.DOCS_E2E_SITE_URL ?? "https://titan.example"
).replace(/\/+$/, "");

/** The sponsored server prices, which the docs read from the site's API. */
const STARTUP_META = {
	hosting: {
		id: "test",
		memoryMb: 4096,
		monthlyCents: 1000,
		name: "Test plan",
		vcpu: 2,
	},
	keyCents: 200,
	plans: [
		{ cents: 1000, id: "Monthly", itemId: "test", keys: 5, months: 1 },
		{ cents: 6000, id: "Biannually", itemId: "test", keys: 30, months: 6 },
	],
	regions: [],
	suggestions: [],
};

const COMPONENT_TAG =
	/<\/?(SiteLink|Tabs|Tab|Callout|Steps|Step|Accordions|Accordion|Cards|Card)\b/;
const FENCE = /^\s*(```|~~~)/;
const LOC = /<loc>([^<]+)<\/loc>/g;
const DOCS_HREF = /href="(\/docs[^"#?]*)(?:#([^"]*))?"/g;
const ID_ATTR = /\bid="([^"]+)"/g;

const API_PAGE = /^\/docs\/api\//;
/** One in this many generated API pages is rendered; all of them are fetched. */
const API_SAMPLE = 20;
/** The rendered pages are split over this many tests, which run in parallel. */
const RENDER_PARTS = [1, 2] as const;
/** Pages fetched at the same time by the links test. */
const FETCHERS = 8;

async function docsPaths(page: Page): Promise<string[]> {
	const res = await page.request.get("/sitemap.xml");
	expect(res.status()).toBe(200);
	const xml = await res.text();
	return [...xml.matchAll(LOC)].map((m) => new URL(m[1] ?? "/").pathname);
}

/** The pages a browser renders: every written page, a sample of the API ones. */
function renderedPaths(paths: string[]): string[] {
	const api = paths.filter((path) => API_PAGE.test(path));
	return [
		...paths.filter((path) => !API_PAGE.test(path)),
		...api.filter((_path, index) => index % API_SAMPLE === 0),
	];
}

/** Lines outside fenced code blocks. */
function proseLines(markdown: string): string[] {
	const out: string[] = [];
	let fenced = false;
	for (const line of markdown.split("\n")) {
		if (FENCE.test(line)) {
			fenced = !fenced;
			continue;
		}
		if (!fenced) {
			out.push(line);
		}
	}
	return out;
}

test.describe("docs site", () => {
	test("favicon, robots.txt and sitemap.xml are served", async ({ page }) => {
		const favicon = await page.request.get("/favicon.ico");
		expect(favicon.status()).toBe(200);
		const robots = await page.request.get("/robots.txt");
		expect(robots.status()).toBe(200);
		expect(await robots.text()).toContain("/sitemap.xml");
		const paths = await docsPaths(page);
		expect(paths).toContain("/docs/casino/provably-fair");
		expect(paths).toContain("/docs/help/downloads");
		expect(paths.length).toBeGreaterThan(40);
	});

	for (const part of RENDER_PARTS) {
		test(`pages render cleanly, part ${part} (console, requests, axe)`, async ({
			page,
		}) => {
			test.setTimeout(8 * 60_000);
			const paths = renderedPaths(await docsPaths(page)).filter(
				(_path, index) => index % RENDER_PARTS.length === part - 1
			);
			const problems: string[] = [];
			let current = "";
			// The main site does not run in this job.
			await page.route(`${SITE_URL}/api/support/startups/meta`, (route) =>
				route.fulfill({
					headers: { "access-control-allow-origin": "*" },
					json: STARTUP_META,
				})
			);
			page.on("console", (msg) => {
				if (msg.type() === "error") {
					problems.push(`${current}: console error: ${msg.text()}`);
				}
			});
			page.on("response", (res) => {
				if (res.status() >= 400) {
					problems.push(`${current}: ${res.status()} ${res.url()}`);
				}
			});
			page.on("requestfailed", (req) => {
				const reason = req.failure()?.errorText ?? "";
				// Navigating away aborts in-flight prefetches; not a failure.
				if (!reason.includes("ERR_ABORTED")) {
					problems.push(`${current}: failed ${req.url()} ${reason}`);
				}
			});
			for (const path of paths) {
				current = path;
				const res = await page.goto(path, { waitUntil: "networkidle" });
				expect(res?.status(), path).toBe(200);
				const { violations } = await new AxeBuilder({ page }).analyze();
				for (const v of violations) {
					if (v.impact === "serious" || v.impact === "critical") {
						const targets = v.nodes
							.slice(0, 3)
							.map((n) => n.target.join(" "))
							.join(", ");
						problems.push(
							`${path}: axe ${v.id} (${v.nodes.length} nodes: ${targets})`
						);
					}
				}
			}
			expect(problems).toEqual([]);
		});
	}

	test("internal links and anchors resolve", async ({ page }) => {
		test.setTimeout(5 * 60_000);
		const paths = await docsPaths(page);
		const pages = new Map<string, Set<string>>();
		const links: { from: string; hash: string; to: string }[] = [];
		const read = async (path: string) => {
			const res = await page.request.get(path);
			expect(res.status(), path).toBe(200);
			const html = await res.text();
			pages.set(
				path,
				new Set([...html.matchAll(ID_ATTR)].map((m) => m[1] ?? ""))
			);
			for (const m of html.matchAll(DOCS_HREF)) {
				links.push({ from: path, hash: m[2] ?? "", to: m[1] ?? "" });
			}
		};
		const queue = paths.values();
		await Promise.all(
			Array.from({ length: FETCHERS }, async () => {
				for (const path of queue) {
					await read(path);
				}
			})
		);
		const broken = links
			.filter(({ hash, to }) => {
				const ids = pages.get(to.replace(/\/$/, "") || "/");
				return !ids || (hash !== "" && !ids.has(decodeURIComponent(hash)));
			})
			.map(({ from, hash, to }) => `${from} → ${to}${hash ? `#${hash}` : ""}`);
		expect([...new Set(broken)]).toEqual([]);
	});

	test("search ranks the page a query names first", async ({ page }) => {
		const first = async (query: string) => {
			const res = await page.request.get(
				`/api/search?query=${encodeURIComponent(query)}`
			);
			expect(res.status()).toBe(200);
			const results = (await res.json()) as { type: string; url: string }[];
			return results.filter((r) => r.type === "page").map((r) => r.url);
		};
		expect((await first("rules"))[0]).toBe("/docs/rules");
		expect((await first("titan+"))[0]).toBe("/docs/economy/titan-plus");
		expect((await first("keys"))[0]).toBe("/docs/economy/titan-plus");
		expect((await first("trade bot")).slice(0, 3)).toContain(
			"/docs/economy/titan-plus"
		);
		expect((await first("provably fair"))[0]).toBe(
			"/docs/casino/provably-fair"
		);
	});

	test("Markdown exports are plain Markdown with absolute site links", async ({
		page,
	}) => {
		const coinflips = await page.request.get("/docs/casino/coinflips.md");
		expect(coinflips.status()).toBe(200);
		const text = await coinflips.text();
		expect(text).toContain(`[coinflips](${SITE_URL}/arcade/coinflips)`);

		const full = await (await page.request.get("/llms-full.txt")).text();
		const raw = proseLines(full).filter((line) => COMPONENT_TAG.test(line));
		expect(raw).toEqual([]);
		// Main-site paths only appear as absolute links.
		expect(full).not.toContain("<SiteLink");
		expect(full).toContain(`${SITE_URL}/plus`);
	});
});
