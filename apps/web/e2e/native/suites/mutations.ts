// The key mutations reach the API with an Idempotency-Key, and a retried
// attempt reuses it.
import { expect, test } from "@playwright/test";

import {
	expectIdempotent,
	expectUuid,
	requestDuring,
} from "../support/network";
import { openEvent, openFavouriteToggle, seen, visit } from "../support/screen";
import { signIn } from "../support/session";

export function idempotentMutations() {
	test("claim a daily reward", async ({ context, page }) => {
		// u06's only manual task (visit) is claimed by the seed; the others are
		// collected automatically (no claim button, see native-daily-claim-auto).
		await signIn(context, "u20");
		await visit(page, "/progress");
		const claim = page.getByRole("button", {
			name: /^Claim \d+ gems for Visit Website/u,
		});
		await expect(claim).toBeVisible();
		const req = await requestDuring(
			page,
			"POST",
			/\/dailies\/[^/]+\/claim$/u,
			() => claim.click()
		);
		expectIdempotent(req, "daily claim");
		const res = await req.response();
		expect(res?.status(), await res?.text()).toBe(200);
	});

	test("RSVP to an event", async ({ page }) => {
		await openEvent(page);
		await expect(seen(page, /Your RSVP/iu)).toBeVisible();
		const maybe = page.getByRole("tab", { name: /^Maybe/u });
		const req = await requestDuring(page, "PUT", /\/rsvp$/u, () =>
			maybe.click()
		);
		expectIdempotent(req, "RSVP");
		expect((await req.response())?.status()).toBe(200);
	});

	test("favourite a server", async ({ page }) => {
		const toggle = await openFavouriteToggle(page, /sg1\.demo\.titan\.tf/u);
		const was = (await toggle.getAttribute("aria-checked")) === "true";
		const req = await requestDuring(page, "PUT", /\/favorite$/u, () =>
			toggle.click()
		);
		expectIdempotent(req, "favourite");
		expect(req.postDataJSON()).toMatchObject({ favorited: !was });
		expect((await req.response())?.status()).toBe(200);
	});

	test("a retried mutation reuses its Idempotency-Key", async ({ page }) => {
		const toggle = await openFavouriteToggle(page, /us2\.demo\.titan\.tf/u);
		const keys: string[] = [];
		let failed = false;
		await page.route(/\/favorite$/u, (route) => {
			if (route.request().method() !== "PUT") {
				return route.continue();
			}
			keys.push(String(route.request().headers()["idempotency-key"]));
			if (!failed) {
				failed = true; // first attempt: a transient 503
				return route.fulfill({
					body: JSON.stringify({
						error: { code: "UNAVAILABLE", message: "x" },
					}),
					contentType: "application/json",
					status: 503,
				});
			}
			return route.continue();
		});
		const ok = page.waitForResponse(
			(r) => r.url().endsWith("/favorite") && r.status() === 200,
			{ timeout: 20_000 }
		);
		await toggle.click();
		await ok;
		expect(keys.length).toBeGreaterThanOrEqual(2);
		expect(new Set(keys).size, `keys: ${keys.join(", ")}`).toBe(1);
		expectUuid(keys[0]);
	});

	test("list an item on the market", async ({ page }) => {
		await visit(page, "/market/sell");
		// Favourited items cannot be listed (disabled, see native-sell-favourite).
		await page.getByRole("radio", { disabled: false }).first().click();
		await page.getByLabel("Listing price").fill("0.40");
		const req = await requestDuring(
			page,
			"POST",
			/\/api\/market\/listings$/u,
			() => page.getByText(/^List for/u).click()
		);
		expectIdempotent(req, "create listing");
		const res = await req.response();
		expect(res?.status(), await res?.text()).toBeLessThan(300);
	});

	test("accept a trade offer", async ({ page }) => {
		await visit(page, "/trades");
		await seen(page, /#[0-9A-F]+\b/iu).click();
		await expect(page).toHaveURL(/\/trades\/\w+/u);
		const accept = page.getByRole("button", { name: "Accept" });
		await expect(accept).toBeVisible();
		const req = await requestDuring(page, "POST", /\/accept$/u, () =>
			accept.click()
		);
		expectIdempotent(req, "accept trade");
		const res = await req.response();
		expect(res?.status(), await res?.text()).toBeLessThan(300);
	});
}
