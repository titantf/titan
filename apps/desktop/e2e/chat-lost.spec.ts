// Chat on a weak connection: a line whose answer was lost, and lines deleted
// while live updates were away. Browser mock (src/lib/mock-chat-lines.ts).
import { expect, type Page, test } from "@playwright/test";

import { open, watch } from "./helpers";

async function openGlobal(page: Page, mocks: string[] = []) {
	await open(page, "chat", ["signed-in", "no-auto-update", ...mocks]);
	await page.getByRole("button", { name: "Start chatting" }).click();
	return page.getByRole("log", { name: "Global messages" });
}

test("a line whose answer was lost is there once, without Retry", async ({
	page,
}) => {
	const log = await openGlobal(page, ["chat-answer-lost"]);
	const box = page.getByRole("textbox", { name: "Message" });
	await box.fill("did this arrive");
	await box.press("Enter");
	await expect(page.getByText("Couldn't connect.")).toBeVisible();
	const retry = log.getByRole("button", { name: "Not sent. Retry" });
	await expect(retry).toHaveCount(0, { timeout: 10_000 });
	await expect(log.getByText("did this arrive")).toHaveCount(1);

	// The same words again are a second line.
	await box.fill("did this arrive");
	await box.press("Enter");
	await expect(log.getByText("did this arrive")).toHaveCount(2);
	await expect(retry).toHaveCount(0);
});

test("lines deleted while live updates were away leave the thread", async ({
	page,
}) => {
	const problems = watch(page);
	const log = await openGlobal(page);
	const deleted = log.getByText("joining", { exact: true });
	const newest = log.getByText("one line too many");
	const kept = log.getByText("upgrade crit resist before the tank");
	await expect(deleted).toBeVisible();
	await page.evaluate(() => {
		const live = window as unknown as Record<
			"deleteInGlobal" | "sayInGlobal",
			(text: string) => void
		>;
		live.sayInGlobal("one line too many");
		live.deleteInGlobal("joining");
		live.deleteInGlobal("one line too many");
	});
	await expect(newest).toBeVisible();
	await expect(deleted).toBeVisible();
	await page.evaluate(() =>
		(window as unknown as { chatIsBack: () => void }).chatIsBack()
	);
	await expect(deleted).toHaveCount(0);
	await expect(newest).toHaveCount(0);
	await expect(kept).toBeVisible();
	expect(problems).toEqual([]);
});
