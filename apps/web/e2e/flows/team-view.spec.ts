// The Team page (#1333) as the seeded `admin`: staff who cannot manage roles see
// who is on the team and their levels, but no role settings, no two-step state
// and no way to add or edit anyone, on the page or through the API. On a
// hand-started (workflow_dispatch) run it also attaches 1440 and 390 shots,
// light and dark, as close proof.
import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import { BASE_URL, storageStateFor } from "../env";
import { forceTheme, routeDemoCdn, type Theme } from "../fixtures";
import { me, openSession } from "./helpers";

const SHOTS =
	process.env.GITHUB_EVENT_NAME === "workflow_dispatch" ||
	process.env.E2E_PROOF_SHOTS === "1";

const VIEWS: { phone: boolean; theme: Theme }[] = [
	{ phone: false, theme: "light" },
	{ phone: false, theme: "dark" },
	{ phone: true, theme: "light" },
	{ phone: true, theme: "dark" },
];

const COLUMNS = [
	"Member",
	"Role",
	"Rank and level",
	"XP",
	"XP today",
	"Actions",
];

interface TeamAnswer {
	items: { grant?: unknown; id: string; role: string }[];
}

test("team page for staff without role rights: the team, and nothing to manage", async ({
	browser,
}, info) => {
	test.setTimeout(180_000);

	// The API: no role settings in the answer, and no role change.
	const { api, context: apiContext } = await openSession(browser, "admin");
	const viewer = await me(api);
	expect(viewer.user.role).toBe("admin");
	const team = await api.get<TeamAnswer>("/api/admin/staff");
	expect(team.status).toBe(200);
	expect(team.body.items.length).toBeGreaterThan(1);
	expect(team.body.items.filter((m) => m.grant !== undefined)).toEqual([]);
	const other = team.body.items.find((m) => m.role === "mod");
	expect(other).toBeDefined();
	const change = await api.send("PUT", `/api/admin/staff/${other?.id}`, {
		nickname: "",
		role: "mod",
	});
	expect(change.status).toBe(403);
	await apiContext.close();

	// The page, on desktop and phone.
	for (const { phone, theme } of VIEWS) {
		const width = phone ? 390 : 1440;
		const context = await browser.newContext({
			baseURL: BASE_URL,
			hasTouch: phone,
			isMobile: phone,
			storageState: storageStateFor("admin"),
			viewport: { height: phone ? 844 : 900, width },
		});
		const page = await context.newPage();
		await routeDemoCdn(page);
		await forceTheme(page, theme);
		await page.goto("/admin/staff");
		const list = page.getByRole(phone ? "list" : "table", {
			exact: true,
			name: "Team",
		});
		await expect(list).toBeVisible();
		if (!phone) {
			await expect(list.getByRole("columnheader")).toHaveText(COLUMNS);
		}
		const main = page.getByRole("main");
		await expect(main.getByRole("button", { name: "Your XP" })).toBeVisible();
		await expect(main.getByRole("button", { name: "Add member" })).toHaveCount(
			0
		);
		await expect(
			main.getByRole("button", { name: /edit (the )?role/i })
		).toHaveCount(0);
		await expect(
			main.getByText(/two-step|role ends|on the game servers/i)
		).toHaveCount(0);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth)
		).toBeLessThanOrEqual(width);

		if (SHOTS) {
			await page
				.waitForLoadState("networkidle", { timeout: 5000 })
				.catch(() => undefined);
			const body = await page.screenshot();
			const name = `1333-team-admin-${width}-${theme}.png`;
			await info.attach(name, { body, contentType: "image/png" });
			const sha1 = createHash("sha1").update(body).digest("hex");
			process.stdout.write(`1333-shot ${name} ${sha1}\n`);
		}
		await context.close();
	}
});
