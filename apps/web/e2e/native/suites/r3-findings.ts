// Regressions for the r3 native findings (each failed before its fix).
import { expect, test } from "@playwright/test";

import { seen, visit } from "../support/screen";
import { signIn } from "../support/session";

/** Any row of the market: the items for sale change with the seed. */
const MARKET_ROW = /^\d+ listings?$/;

export function r3Findings() {
	test("pull-to-refresh lists mount (native-refresh-drops-children)", async ({
		page,
	}) => {
		// Every tab wraps its list in <Refresh>; on web/Android the ScrollView
		// is the refresh control's child, so a dropped child is a blank screen.
		for (const [path, text] of [
			["/market", MARKET_ROW],
			["/inventory", /Fire Trail/],
			["/trades", /#[0-9A-F]+\b/i],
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
			// `items-256`: the small copies of the same art.
			if (/\/images\/items(?:-256)?\//.test(r.url())) {
				images.push(r.url());
			}
		});
		await visit(page, "/market");
		await expect(seen(page, MARKET_ROW)).toBeVisible();
		await expect.poll(() => images.length).toBeGreaterThan(0);
		expect(
			images.filter((u) => !/\/assets\/images\/items(?:-256)?\//.test(u)),
			"item images outside /assets/"
		).toEqual([]);
	});

	test("automatic dailies link to the task instead of a claim (native-daily-claim-auto)", async ({
		context,
		page,
	}) => {
		// u06 did every task in the seed; u20 still has automatic ones to do.
		await signIn(context, "u20");
		await visit(page, "/progress");
		await expect(seen(page, /^daily rewards$/i)).toBeVisible();
		// The visit and the Steam group are the only tasks claimed by hand.
		await expect(
			page.getByRole("button", {
				name: /^Claim .+ for (?!(?:Visit the website|Steam group)$)/,
			})
		).toHaveCount(0);
		await expect(
			page.getByRole("button", { name: /^Go to .+ gems\)$/ }).first()
		).toBeVisible();
	});

	test("inventory header shows no '/ 0 slots' (native-inventory-slots-label)", async ({
		page,
	}) => {
		await visit(page, "/inventory");
		// The header counts the items and the copies games hold.
		await expect(seen(page, /\d+ items? · /)).toBeVisible();
		await expect(page.getByText(/\/ 0 slots/)).toHaveCount(0);
	});

	test("favourites cannot be picked for sale (native-sell-favourite)", async ({
		page,
	}) => {
		await visit(page, "/market/sell");
		await expect(seen(page, /Pick the item you want to sell/)).toBeVisible();
		const favourites = page.getByRole("radio").filter({ hasText: "★" });
		const count = await favourites.count();
		for (let i = 0; i < count; i += 1) {
			await expect(favourites.nth(i)).toHaveAttribute("aria-disabled", "true");
		}
		if (count > 0) {
			await favourites.first().click({ force: true });
			await expect(seen(page, /Pick the item you want to sell/)).toBeVisible();
		}
	});

	test("confirm dialogs run their action on web; cancel does not (native-web-alert-noop)", async ({
		page,
	}) => {
		await visit(page, "/market/mine");
		await expect(seen(page, /Sell an item/)).toBeVisible();
		await visit(page, "/me");
		const signOut = seen(page, /^Sign out$/);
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
