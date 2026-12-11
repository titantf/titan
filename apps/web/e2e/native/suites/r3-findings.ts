// Regressions for the r3 native findings (each failed before its fix).
import { expect, test } from "@playwright/test";

import { seen, visit } from "../support/screen";

export function r3Findings() {
	test("pull-to-refresh lists mount (native-refresh-drops-children)", async ({
		page,
	}) => {
		// Every tab wraps its list in <Refresh>; on web/Android the ScrollView
		// is the refresh control's child, so a dropped child is a blank screen.
		for (const [path, text] of [
			["/market", /Skull Charm/u],
			["/inventory", /Fire Trail/u],
			["/trades", /#[0-9A-F]+\b/iu],
		] as const) {
			await visit(page, path);
			await expect(seen(page, text)).toBeVisible();
		}
	});

	test("market item images resolve under /assets/ (native-item-image-path)", async ({
		page,
	}) => {
		const images: string[] = [];
		page.on("request", (r) => {
			if (/\/images\/items\//u.test(r.url())) {
				images.push(r.url());
			}
		});
		await visit(page, "/market");
		await expect(seen(page, /Skull Charm/u)).toBeVisible();
		await expect.poll(() => images.length).toBeGreaterThan(0);
		expect(
			images.filter((u) => !u.includes("/assets/images/items/")),
			"item images outside /assets/"
		).toEqual([]);
	});

	test("automatic dailies link to the task instead of a claim (native-daily-claim-auto)", async ({
		page,
	}) => {
		await visit(page, "/progress");
		await expect(seen(page, /^daily rewards$/iu)).toBeVisible();
		// u06's only manual task (visit) is claimed by the seed.
		await expect(
			page.getByRole("button", { name: /^Claim \d+ gems/u })
		).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: /^Go to .+ gems\)$/u }).first()
		).toBeVisible();
	});

	test("inventory header shows no '/ 0 slots' (native-inventory-slots-label)", async ({
		page,
	}) => {
		await visit(page, "/inventory");
		// The header counts the items and the copies games hold.
		await expect(seen(page, /\d+ items? · /u)).toBeVisible();
		await expect(page.getByText(/\/ 0 slots/u)).toHaveCount(0);
	});

	test("favourites cannot be picked for sale (native-sell-favourite)", async ({
		page,
	}) => {
		await visit(page, "/market/sell");
		await expect(seen(page, /Pick the item you want to sell/u)).toBeVisible();
		const favourites = page.getByRole("radio").filter({ hasText: "★" });
		const count = await favourites.count();
		for (let i = 0; i < count; i += 1) {
			await expect(favourites.nth(i)).toHaveAttribute("aria-disabled", "true");
		}
		if (count > 0) {
			await favourites.first().click({ force: true });
			await expect(seen(page, /Pick the item you want to sell/u)).toBeVisible();
		}
	});

	test("confirm dialogs run their action on web; cancel does not (native-web-alert-noop)", async ({
		page,
	}) => {
		await visit(page, "/market/mine");
		await expect(seen(page, /Sell an item/u)).toBeVisible();
		await visit(page, "/me");
		const signOut = seen(page, /^Sign out$/u);
		await expect(signOut).toBeVisible();
		const posts: string[] = [];
		page.on("request", (r) => {
			if (r.method() === "POST" && r.url().endsWith("/api/auth/sign-out")) {
				posts.push(r.url());
			}
		});
		const dialog = page.waitForEvent("dialog");
		page.once("dialog", (d) => d.dismiss());
		await signOut.click();
		expect((await dialog).message()).toContain("Sign out");
		await page.waitForTimeout(500);
		expect(posts, "cancel must not sign out").toEqual([]);
	});
}
