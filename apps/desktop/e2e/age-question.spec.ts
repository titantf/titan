// The 16+ question of titan.tf inside the launcher
// (src/components/age-question.tsx), against the browser mock.
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

/** Folder for screenshots of the page; none are taken without it. */
const SHOTS = process.env.AGE_SHOTS;

const question = (page: Page) =>
	page.getByRole("dialog", { name: "Confirm your age" });
const yes = (page: Page) =>
	page.getByRole("button", { name: "Confirm I'm 16 or older" });

async function shot(page: Page, name: string) {
	if (SHOTS) {
		await page.waitForTimeout(400);
		await page.screenshot({ path: `${SHOTS}/${name}.png` });
	}
}

for (const theme of ["light", "dark"] as const) {
	test(`a new account confirms its age and is in (${theme})`, async ({
		page,
	}) => {
		const problems = watch(page);
		await page.emulateMedia({ colorScheme: theme });
		await page.goto("/?mock=age-unanswered#home");
		await page.getByRole("button", { name: "Sign in with Titan" }).click();
		await expect(question(page)).toBeVisible();
		await expect(page.getByText("Signed in as")).toHaveCount(0);
		await shot(page, `question-${theme}`);
		expect(await seriousViolations(page, "[role='dialog']")).toEqual([]);

		await yes(page).click();
		await expect(question(page)).toHaveCount(0);
		await expect(
			page.getByText("Signed in as Heavy Weapons Guy")
		).toBeVisible();
		await expect(
			page
				.getByRole("region", { name: "Account" })
				.getByText("new notifications")
		).toBeVisible();
		expect(problems).toEqual([]);
	});
}

test("put off: playing goes on, and the Feed, Home and Account ask again", async ({
	page,
}) => {
	await page.goto("/?mock=signed-in,age-unanswered#home");
	await expect(question(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(question(page)).toHaveCount(0);
	await expect(
		page
			.getByRole("region", { exact: true, name: "Play" })
			.getByRole("button", { exact: true, name: "Play" })
	).toBeEnabled();
	const again = page.getByRole("button", { name: "Confirm your age" });
	await expect(again).toBeVisible();
	await shot(page, "home-put-off");
	await again.click();
	await expect(question(page)).toBeVisible();
	await page.keyboard.press("Escape");

	const nav = page.getByRole("navigation", { name: "Pages" });
	await nav.getByRole("button", { name: "Feed" }).click();
	await expect(question(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(question(page)).toHaveCount(0);

	await page.goto("/?mock=signed-in,age-unanswered#account");
	await expect(question(page)).toBeVisible();
	await page.keyboard.press("Escape");
	await shot(page, "account-put-off");
	await again.click();
	await yes(page).click();
	await expect(question(page)).toHaveCount(0);
	await expect(again).toHaveCount(0);
});

test("an answer that isn't saved says so and can be sent again", async ({
	page,
}) => {
	await page.goto("/?mock=signed-in,age-unanswered,age-fails#home");
	await yes(page).click();
	await expect(question(page).getByRole("alert")).toContainText(
		"Couldn't connect"
	);
	await yes(page).click();
	await expect(question(page)).toHaveCount(0);
});

test("under 16: signed out, with the reason", async ({ page }) => {
	const refused = page.getByRole("dialog", {
		name: "You can't use your Titan account",
	});
	await page.goto("/?mock=signed-in,age-unanswered#home");
	await page.getByRole("button", { name: "I'm under 16" }).click();
	await expect(refused).toBeVisible();
	// The question has left and the answer has finished coming in: axe reads
	// a box still fading as faint text.
	await expect(question(page)).toHaveCount(0);
	await expect
		.poll(() =>
			refused.evaluate(
				(box) =>
					box
						.getAnimations({ subtree: true })
						.filter((motion) => motion instanceof CSSTransition).length
			)
		)
		.toBe(0);
	await shot(page, "under-16");
	expect(await seriousViolations(page, "[role='dialog']")).toEqual([]);
	await refused.getByRole("button", { name: "OK" }).click();
	await expect(refused).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Sign in with Titan" })
	).toBeVisible();

	// The same account signing in again.
	await page.goto("/?mock=signed-in,age-under16#account");
	await expect(refused).toBeVisible();
	await refused.getByRole("button", { name: "OK" }).click();
	await expect(refused).toHaveCount(0);
	await expect(
		page.getByRole("button", { name: "Sign in with Titan" })
	).toBeVisible();
});

test("an answered account is never asked", async ({ page }) => {
	await open(page, "account", ["signed-in"]);
	await expect(page.getByText("Steam ID 76561198000000000")).toBeVisible();
	await expect(page.getByRole("dialog")).toHaveCount(0);
});
