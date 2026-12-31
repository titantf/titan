// What ended while the window was in the tray (`?mock=late-results`): a backup
// that failed, and a hit sound that asks which of its sounds to use.
import { expect, test } from "@playwright/test";

import { seriousViolations, watch } from "./helpers";

test("a backup and a sound that ended without the window say so (#5651, #5652)", async ({
	page,
}) => {
	const problems = watch(page);
	await page.goto("/?mock=late-results,no-auto-update#home");
	const question = page.getByRole("alertdialog", {
		name: "Pick your hit sound",
	});
	await expect(question).toContainText("Small Bells comes with 2 sounds.");
	await expect(question.getByRole("radio")).toHaveCount(2);
	expect(await seriousViolations(page, "[role=alertdialog]")).toEqual([]);
	await expect(
		page.getByText(
			"The backup didn't finish. There isn't enough space on the drive."
		)
	).toBeVisible();

	// Each is told once: another page does not ask again.
	await question.getByRole("button", { name: "Cancel" }).click();
	await expect(question).toHaveCount(0);
	await page.getByRole("button", { exact: true, name: "Downloads" }).click();
	await expect(page.getByRole("heading", { level: 1 })).toHaveText("Downloads");
	await expect(question).toHaveCount(0);
	expect(problems).toEqual([]);
});
