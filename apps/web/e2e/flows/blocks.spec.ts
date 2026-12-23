// Blocking another player (#216), end to end as the seeded `user`: Block from
// the player's profile "…" menu (with the confirmation), the blocked player in
// Settings > Privacy > Blocked players with Unblock, and their posts gone from
// the activity feed and their profile until the unblock. The target is a seeded
// player no other flow signs in as, and the test unblocks again, so parallel
// flows and re-runs see the same data. On a hand-started (workflow_dispatch)
// CI run it also attaches 1440 and 390 shots, light and dark, as close proof.
import { createHash } from "node:crypto";

import {
	type Browser,
	expect,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import { BASE_URL, ROLE_USERS, storageStateFor } from "../env";
import { forceTheme, routeDemoCdn, type Theme } from "../fixtures";
import { loadSeedIds } from "../routes";
import { type Api, openSession } from "./helpers";

test.describe.configure({ mode: "default" });

const SHOTS =
	process.env.GITHUB_EVENT_NAME === "workflow_dispatch" ||
	process.env.E2E_PROOF_SHOTS === "1";

const VIEWS: { phone: boolean; theme: Theme; width: number }[] = [
	{ phone: false, theme: "light", width: 1440 },
	{ phone: false, theme: "dark", width: 1440 },
	{ phone: true, theme: "light", width: 390 },
	{ phone: true, theme: "dark", width: 390 },
];

interface FeedPage {
	items: { author: { id: string; name: string } | null }[];
}

interface Target {
	id: string;
	name: string;
	steamId: string;
}

async function settle(page: Page) {
	await page
		.waitForLoadState("networkidle", { timeout: 5000 })
		.catch(() => undefined);
	await page.waitForTimeout(400);
}

async function viewSession(browser: Browser, view: (typeof VIEWS)[number]) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: view.phone,
		isMobile: view.phone,
		storageState: storageStateFor("user"),
		viewport: { height: view.phone ? 844 : 900, width: view.width },
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	await forceTheme(page, view.theme);
	return { context, page };
}

async function shoot(
	page: Page,
	info: TestInfo,
	what: string,
	view: (typeof VIEWS)[number]
) {
	if (!SHOTS) {
		return;
	}
	const body = await page.screenshot();
	const name = `216-${what}-${view.width}-${view.theme}.png`;
	await info.attach(name, { body, contentType: "image/png" });
	const sha1 = createHash("sha1").update(body).digest("hex");
	process.stdout.write(`216-shot ${name} ${sha1}\n`);
}

/** Posts by the target in the viewer's activity feed (first page). */
async function postsBy(api: Api, target: Target) {
	const res = await api.get<FeedPage>("/api/social/feed?limit=50");
	expect(res.status).toBe(200);
	return res.body.items.filter((p) => p.author?.id === target.id).length;
}

/** A seeded author with posts in the feed whom no flow signs in as. */
async function pickTarget(api: Api): Promise<Target> {
	const ids = loadSeedIds();
	const signedIn = new Set<string>(Object.values(ROLE_USERS));
	const res = await api.get<FeedPage>("/api/social/feed?limit=50");
	expect(res.status).toBe(200);
	for (const post of res.body.items) {
		const person = ids.people.find(
			(p) => p.id === post.author?.id && !signedIn.has(p.key)
		);
		if (person && post.author) {
			return { id: person.id, name: post.author.name, steamId: person.steamId };
		}
	}
	throw new Error("No seeded author outside the e2e sessions in the feed");
}

test("block from a profile, list in Settings > Privacy, posts hidden from the feed, unblock", async ({
	browser,
}, info) => {
	test.setTimeout(240_000);
	const { api, context: apiContext } = await openSession(browser, "user");
	const target = await pickTarget(api);
	const blockPath = `/api/social/blocks/${target.steamId}`;
	// A re-run against the same database starts unblocked.
	expect((await api.send("PUT", blockPath, { blocked: false })).status).toBe(
		200
	);
	const before = await postsBy(api, target);
	expect(before).toBeGreaterThan(0);

	try {
		// 1. The profile's "…" menu offers Block (every size and theme).
		for (const [i, view] of VIEWS.entries()) {
			const { context, page } = await viewSession(browser, view);
			await page.goto(`/u/${target.steamId}`);
			await settle(page);
			await page
				.getByRole("button", { exact: true, name: `More for ${target.name}` })
				.filter({ visible: true })
				.first()
				.click();
			const row = page
				.getByRole("menuitem", { name: `Block ${target.name}` })
				.or(page.getByRole("button", { name: `Block ${target.name}` }))
				.filter({ visible: true })
				.first();
			await expect(row).toBeEnabled();
			await shoot(page, info, "profile-menu", view);
			if (i === VIEWS.length - 1) {
				// 2. Block it from here, through the confirmation.
				await row.click();
				const dialog = page
					.getByRole("alertdialog")
					.or(page.getByRole("dialog"))
					.filter({ hasText: `Block ${target.name}?` });
				await expect(dialog).toBeVisible();
				await shoot(page, info, "confirm", view);
				await dialog
					.getByRole("button", { exact: true, name: "Block" })
					.click();
				await expect
					.poll(async () => (await api.get(blockPath)).body)
					.toMatchObject({ blocked: true });
			}
			await context.close();
		}

		// 3. Their posts leave the feed.
		expect(await postsBy(api, target)).toBe(0);

		// Their profile says so instead of their posts, with Unblock (#1313).
		for (const view of VIEWS) {
			const { context, page } = await viewSession(browser, view);
			await page.goto(`/u/${target.steamId}`);
			await settle(page);
			await expect(page.getByText(`You blocked ${target.name}.`)).toBeVisible();
			await expect(
				page.getByRole("button", { name: `Unblock ${target.name}` }).last()
			).toBeVisible();
			await shoot(page, info, "profile-blocked", view);
			await context.close();
		}

		// 4. Settings > Privacy > Blocked players lists them with Unblock.
		for (const view of VIEWS) {
			const { context, page } = await viewSession(browser, view);
			await page.goto("/settings/privacy#blocked-players");
			await settle(page);
			const unblock = page.getByRole("button", {
				name: `Unblock ${target.name}`,
			});
			await expect(unblock).toBeVisible();
			await unblock.scrollIntoViewIfNeeded();
			await shoot(page, info, "settings-blocked", view);
			await page.goto("/activity");
			await settle(page);
			await shoot(page, info, "feed", view);
			if (view === VIEWS.at(-1)) {
				// 5. Unblock from the list: the row turns into "Block again".
				await page.goto("/settings/privacy#blocked-players");
				await settle(page);
				await page
					.getByRole("button", { name: `Unblock ${target.name}` })
					.click();
				await expect(
					page.getByRole("button", { name: `Block again ${target.name}` })
				).toBeVisible();
				await shoot(page, info, "settings-unblocked", view);
			}
			await context.close();
		}

		// 6. Their posts are back (other flows may post meanwhile, so not an
		// exact count).
		await expect
			.poll(async () => (await api.get(blockPath)).body)
			.toMatchObject({ blocked: false });
		expect(await postsBy(api, target)).toBeGreaterThan(0);
	} finally {
		await api.send("PUT", blockPath, { blocked: false });
		await apiContext.close();
	}
});
