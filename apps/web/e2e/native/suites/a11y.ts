// r5: every visible focusable element has a role and a name; section titles
// are headings (native-a11y-unlabeled-controls).
import { expect, test } from "@playwright/test";

import { visit } from "../support/screen";

export function controlNames() {
	test("controls have a role and a name; section titles are headings (native-a11y-unlabeled-controls)", async ({
		page,
	}) => {
		for (const path of [
			"/",
			"/forum",
			"/servers",
			"/me",
			"/settings/notifications",
			"/settings/licenses",
		]) {
			await visit(page, path);
			await page.waitForTimeout(500);
			const { checked, unnamed } = await page.evaluate(() => {
				const out: string[] = [];
				let count = 0;
				const nodes = document.querySelectorAll(
					'[tabindex="0"], button, a[href], [role="button"], [role="link"], [role="switch"], [role="tab"], [role="radio"], [role="checkbox"]'
				);
				const implicit: Record<string, string> = {
					A: "link",
					BUTTON: "button",
				};
				for (const el of nodes) {
					const box = el.getBoundingClientRect();
					if (box.width === 0 || box.height === 0) {
						continue;
					}
					if (el.closest('[aria-hidden="true"]')) {
						continue;
					}
					count += 1;
					const role = el.getAttribute("role") ?? implicit[el.tagName];
					// Icon fonts render private-use glyphs, which are not a name.
					const name = (el.getAttribute("aria-label") ?? el.textContent ?? "")
						.replace(/[-]/gu, "")
						.trim();
					if (!(role && name)) {
						out.push(
							`${role ?? "no role"} / ${name || "no name"}: ${el.outerHTML.slice(0, 120)}`
						);
					}
				}
				return { checked: count, unnamed: out };
			});
			expect(checked, `${path}: focusable elements found`).toBeGreaterThan(3);
			expect.soft(unnamed, `${path}: focusable without role/name`).toEqual([]);
		}
		await visit(page, "/forum");
		await expect(
			page
				.getByRole("button", {
					name: /Server crash during boss wave, by .+ comments?$/u,
				})
				.first()
		).toBeVisible();
		await expect(
			page
				.getByRole("button", { name: /Switch to (?:dark|light) theme/u })
				.first()
		).toBeVisible();
		await visit(page, "/me");
		await expect(
			page.getByRole("heading", { name: /^Balances$/iu }).first()
		).toBeVisible();
	});
}
