// The large picture of a campaign pass stands there from the page's first
// draw. It pops in only when the player picks another reward: starting from
// nothing, it counted as seen seconds late on a slow phone (#1459).
import { expect, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { clickUntil } from "./helpers";

const SHOTS = process.env.E2E_PROOF_SHOTS === "1";
const PASS = "/battlepass/harvest-moon";
const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
] as const;

for (const size of SIZES) {
	test(`a pass picture pops in only once picked (${size.width}) (#1459)`, async ({
		browser,
	}, info) => {
		// Signed out it opens on the last tier, which has a reward.
		const context = await browser.newContext({
			baseURL: BASE_URL,
			storageState: { cookies: [], origins: [] },
			viewport: size,
		});
		const page = await context.newPage();
		await routeDemoCdn(page);
		await page.goto(PASS);
		const picture = page.locator(".bpc-stage-art");
		await expect(picture).toBeVisible();
		await expect(picture).toHaveCSS("animation-name", "none");
		await expect(picture).toHaveCSS("opacity", "1");
		if (SHOTS) {
			await info.attach(`pass-picture-${size.width}.png`, {
				body: await page.screenshot(),
				contentType: "image/png",
			});
		}

		const other = page.locator('.bpc-item-btn[aria-pressed="false"]').first();
		await clickUntil(other, page.locator(".bpc-stage-art[data-pop]"));
		await expect(picture).toHaveCSS("animation-name", "bpc-pop");
		await expect(picture).toHaveCSS("opacity", "1");
		await context.close();
	});
}
