// A pinned post says so wherever it shows (#1575): in the feed, on its own
// page and in the dialog over the feed, at desktop 1440 and phone 390. Staff
// pin and unpin it from the menu there and the line follows at once. On a
// hand-started (workflow_dispatch) run it also attaches shots, as close proof.
import {
	expect,
	type Locator,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import { forceTheme } from "../fixtures";
import { type Api, openSession, runId } from "./helpers";

const SHOTS =
	process.env.GITHUB_EVENT_NAME === "workflow_dispatch" ||
	process.env.E2E_PROOF_SHOTS === "1";

const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
] as const;
type Size = (typeof SIZES)[number];

/** The guild of the demo's `user` (seed-demo/sections/guilds.ts). */
const GUILD = "OWL";

/** A picture of what shows, on a hand-started run. */
async function look(page: Page, info: TestInfo, size: Size, what: string) {
	if (!SHOTS) {
		return;
	}
	await page
		.waitForLoadState("networkidle", { timeout: 5000 })
		.catch(() => undefined);
	const body = await page.screenshot();
	const name = `1575-${what}-${size.width}.png`;
	await info.attach(name, { body, contentType: "image/png" });
}

async function write(api: Api, path: string, body: object): Promise<string> {
	const res = await api.send<{ post: { id: string } }>("POST", path, body);
	expect(res.status).toBe(201);
	return res.body.post.id;
}

/** Opens the menu of the post in `root` and picks `label`. */
async function pick(page: Page, root: Locator, label: string) {
	const item = page.getByText(label, { exact: true });
	await expect(async () => {
		if (!(await item.isVisible())) {
			await root.getByRole("button", { name: "Post actions" }).click();
		}
		await expect(item).toBeVisible({ timeout: 3000 });
	}).toPass({ timeout: 20_000 });
	await item.click();
}

/** The post in the feed, opened in the dialog over it. */
async function openDialog(page: Page, id: string) {
	const card = page.locator(`main #post-${id}`);
	await card.locator(`a[href="/activity/${id}"]`).first().click();
	const dialog = page.getByRole("dialog", { exact: true, name: "Post" });
	await expect(dialog.locator(`#post-${id}`)).toBeVisible();
	return dialog;
}

for (const size of SIZES) {
	test(`a pin to home shows on the post's page and in its dialog (#1575, ${size.width})`, async ({
		browser,
	}, info) => {
		const { api, context, page } = await openSession(browser, "admin");
		await page.setViewportSize(size);
		await forceTheme(page, "dark");
		const id = await write(api, "/api/social/posts", {
			content: `Tour tonight at nine, all welcome. ${runId()}`,
		});
		const post = `#post-${id}`;
		const line = `[data-home-pin] + ${post}`;
		const main = page.locator("main");

		// Pinned on its own page: the line is there at once, and after a reload.
		await page.goto(`/activity/${id}`);
		await expect(main.locator(post)).toBeVisible();
		await expect(main.locator(line)).toHaveCount(0);
		await pick(page, main.locator(post), "Pin to home");
		await expect(main.locator(line)).toBeVisible();
		await page.reload();
		await expect(main.locator(line)).toBeVisible();
		await look(page, info, size, "page");

		// The feed and the dialog over it draw the same line.
		await page.goto("/activity");
		await expect(main.locator(line)).toBeVisible();
		await look(page, info, size, "feed");
		const dialog = await openDialog(page, id);
		await expect(dialog.locator(line)).toBeVisible();
		await look(page, info, size, "dialog");

		// Unpinned in the dialog: gone there and in the feed behind it.
		await pick(page, dialog.locator(post), "Unpin from home");
		await expect(dialog.locator(line)).toHaveCount(0);
		await expect(main.locator(line)).toHaveCount(0);
		await expect(dialog.locator(post)).toBeVisible();
		await look(page, info, size, "dialog-unpinned");

		await api.send("DELETE", `/api/social/posts/${id}`);
		await context.close();
	});

	test(`a guild's pin shows on the post's page and in its dialog (#1575, ${size.width})`, async ({
		browser,
	}, info) => {
		const { api, context, page } = await openSession(browser, "user");
		await page.setViewportSize(size);
		await forceTheme(page, "dark");
		const path = `/api/guilds/${GUILD}/posts`;
		const id = await write(api, path, {
			content: `Guild night on Friday. ${runId()}`,
			guildOnly: false,
		});
		const pin = await api.send("PUT", `${path}/${id}/pin`, { pinned: true });
		expect(pin.status).toBe(200);
		const line = `[data-guild-strip]:has(+ #post-${id})`;

		await page.goto(`/activity/${id}`);
		await expect(page.locator("main").locator(line)).toContainText("Pinned");
		await look(page, info, size, "guild-page");

		await page.goto("/activity");
		const dialog = await openDialog(page, id);
		await expect(dialog.locator(line)).toContainText("Pinned");
		await look(page, info, size, "guild-dialog");

		await api.send("DELETE", `/api/social/posts/${id}`);
		await context.close();
	});
}
