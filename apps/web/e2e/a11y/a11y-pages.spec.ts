// Whole pages, one test for each route (project `a11y`): labelled fields,
// headings and the main landmark, and no sideways scroll at 320 px.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import type { SessionRole } from "../env";
import { loadSeedIds } from "../routes";
import { session, settle } from "./kit";

const ids = () => loadSeedIds().routes;

interface RouteCase {
	name: string;
	path: () => string;
	role: SessionRole | "signed-out";
}

const LABEL_ROUTES: RouteCase[] = [
	{ name: "/inventory", path: () => "/inventory", role: "user" },
	{ name: "/forum/new", path: () => "/forum/new", role: "user" },
	{
		name: "/forum/thread/[id]",
		path: () => `/forum/thread/${ids()["forum/thread/[id]"]}`,
		role: "user",
	},
	{ name: "/tickets", path: () => "/tickets", role: "user" },
	{ name: "/workshop", path: () => "/workshop", role: "user" },
	{ name: "/bank", path: () => "/bank", role: "user" },
	{
		name: "/admin/servers/game-api",
		path: () => "/admin/servers/game-api",
		role: "admin",
	},
	{ name: "/admin/forum/tags", path: () => "/admin/forum/tags", role: "admin" },
];

for (const r of LABEL_ROUTES) {
	test(`form fields are labelled: ${r.name} (${r.role})`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, r.role);
		const res = await page.goto(r.path());
		test.skip((res?.status() ?? 404) >= 400, "page not available in this seed");
		await settle(page);
		const result = await new AxeBuilder({ page })
			.withRules(["label", "aria-input-field-name", "select-name"])
			.analyze();
		expect(
			result.violations.flatMap((v) =>
				v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`)
			)
		).toEqual([]);
		await context.close();
	});
}

const HEADING_ROUTES: RouteCase[] = [
	{ name: "/stats", path: () => "/stats", role: "signed-out" },
	{ name: "/chat", path: () => "/chat", role: "user" },
	{ name: "/login", path: () => "/login", role: "signed-out" },
	{ name: "/success", path: () => "/success", role: "user" },
	{
		name: "/activity/[id]",
		path: () => `/activity/${ids()["activity/[id]"]}`,
		role: "user",
	},
	{
		name: "/arcade/giveaways/[id]",
		path: () => `/arcade/giveaways/${ids()["casino/giveaways/[id]"]}`,
		role: "user",
	},
	{ name: "/calendar", path: () => "/calendar", role: "signed-out" },
	{ name: "/blog", path: () => "/blog", role: "signed-out" },
	{ name: "/workshop", path: () => "/workshop", role: "signed-out" },
	{ name: "/contracts/market", path: () => "/contracts/market", role: "user" },
	{ name: "/settings/privacy", path: () => "/settings/privacy", role: "user" },
];

for (const r of HEADING_ROUTES) {
	test(`one h1, no skipped levels, a main landmark: ${r.name}`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, r.role);
		await page.goto(r.path());
		await settle(page);
		await expect(page.locator("h1")).toHaveCount(1);
		const result = await new AxeBuilder({ page })
			.withRules(["page-has-heading-one", "heading-order", "landmark-one-main"])
			.analyze();
		expect(
			result.violations.flatMap((v) =>
				v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`)
			)
		).toEqual([]);
		await context.close();
	});
}

const REFLOW_ROUTES: Omit<RouteCase, "role">[] = [
	{
		name: "/forum/thread/[id]",
		path: () => `/forum/thread/${ids()["forum/thread/[id]"]}`,
	},
	{ name: "/servers", path: () => "/servers" },
	{ name: "/forum", path: () => "/forum" },
];

for (const r of REFLOW_ROUTES) {
	test(`no horizontal scroll at 320 px: ${r.name}`, async ({ browser }) => {
		const { context, page } = await session(browser, "user", {
			viewport: { height: 180, width: 320 },
		});
		await page.goto(r.path());
		await settle(page);
		const overflow = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
		await context.close();
	});
}
