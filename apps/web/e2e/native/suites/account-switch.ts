// The persisted offline cache and paused mutations are cleared when another
// account signs in; sign-out clears the cache and its owner.
import { expect, test } from "@playwright/test";

import { readStore } from "../support/network";
import { openFavouriteToggle, seen, visit } from "../support/screen";
import { API, signIn } from "../support/session";

export function accountSwitch() {
	test("offline cache and paused mutations are cleared for another account", async ({
		context,
		page,
	}) => {
		const a = await signIn(context, "u06");
		await visit(page, "/me");
		await expect(seen(page, a.user.name)).toBeVisible();
		await visit(page, "/inventory");
		await expect(seen(page, /Fire Trail/u)).toBeVisible();
		await page.waitForTimeout(1500); // persister throttle: 1 s
		const before = await readStore(page);
		expect(before.owner).toBe(a.user.id);
		expect(before.cache).toContain(a.user.name);

		// Queue a mutation while the API is unreachable and the app knows it
		// is offline: it is paused and persisted with the cache.
		const toggle = await openFavouriteToggle(page, /us1\.demo\.titan\.tf/u);
		await page.route(`${API}/**`, (route) =>
			route.abort("internetdisconnected")
		);
		await page.evaluate(() => window.dispatchEvent(new Event("offline")));
		await toggle.click();
		await page.waitForTimeout(1500);
		const offline = await readStore(page);
		expect(offline.cache, "paused mutation persisted").toContain("/favorite");

		// Restart signed in as another account (A's session ended elsewhere).
		const b = await signIn(context, "u07");
		const writes: string[] = [];
		page.on("request", (r) => {
			if (
				r.method() !== "GET" &&
				r.method() !== "OPTIONS" &&
				r.url().startsWith(API)
			) {
				writes.push(`${r.method()} ${r.url()}`);
			}
		});
		await page.unroute(`${API}/**`);
		await visit(page, "/me");
		await expect(seen(page, b.user.name)).toBeVisible();
		await page.waitForTimeout(2000);
		const after = await readStore(page);
		expect(after.owner).toBe(b.user.id);
		expect(after.cache, "A's cached data is gone").not.toContain(a.user.name);
		expect(after.cache, "A's paused mutation is gone").not.toContain(
			"/favorite"
		);
		expect(writes, "A's paused mutation is not replayed as B").toEqual([]);
		await expect(page.getByText(a.user.name)).toHaveCount(0);
	});

	test("sign out clears the cache and its owner", async ({ context, page }) => {
		const a = await signIn(context, "u07");
		page.on("dialog", (d) => d.accept());
		await visit(page, "/me");
		await expect(seen(page, a.user.name)).toBeVisible();
		await page.waitForTimeout(1500);
		expect((await readStore(page)).owner).toBe(a.user.id);
		const [res] = await Promise.all([
			page.waitForResponse(
				(r) =>
					r.request().method() === "POST" &&
					r.url().endsWith("/api/auth/sign-out")
			),
			seen(page, /^Sign out$/u).click(),
		]);
		expect(res.status(), await res.text()).toBe(200);
		await expect(seen(page, /Sign in with Steam/u)).toBeVisible();
		await page.waitForTimeout(1500);
		const after = await readStore(page);
		expect(after.owner).toBeNull();
		expect(after.cache).not.toContain(a.user.name);
	});
}
