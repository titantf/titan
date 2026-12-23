// Shared helpers for the desktop e2e specs (browser mock at 900×600).
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** Console errors and failed requests seen by the page. */
export function watch(page: Page) {
	const problems: string[] = [];
	page.on("console", (msg) => {
		if (msg.type() === "error" || msg.type() === "warning") {
			problems.push(`console.${msg.type()}: ${msg.text()}`);
		}
	});
	page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
	page.on("response", (res) => {
		if (res.status() >= 400) {
			problems.push(`${res.status()} ${res.url()}`);
		}
	});
	page.on("requestfailed", (req) =>
		problems.push(`failed ${req.url()}: ${req.failure()?.errorText}`)
	);
	return problems;
}

export async function open(page: Page, hash: string, mocks: string[] = []) {
	const query = mocks.length > 0 ? `?mock=${mocks.join(",")}` : "";
	await page.goto(`/${query}#${hash}`);
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** `within`: only that part, such as an open menu (the page behind it is out of reach). */
export async function seriousViolations(page: Page, within = "html") {
	const { violations } = await new AxeBuilder({ page })
		.include(within)
		.analyze();
	return violations
		.filter((v) => v.impact === "serious" || v.impact === "critical")
		.map((v) => `${v.id} (${v.nodes.length})`);
}

/** What the sidebar's PLAY opens (#1505): Play, Servers and Idle mode. */
export const playMenu = (page: Page) =>
	page.getByRole("dialog", { name: "Play menu" });

/** Starts TF2 the way a player does: PLAY, then Play in its menu. */
export async function startTf2(page: Page) {
	await page
		.locator("#app-sidebar")
		.getByRole("button", { name: "Play Team Fortress 2" })
		.click();
	await playMenu(page).getByRole("button", { name: /^Play/u }).click();
}
