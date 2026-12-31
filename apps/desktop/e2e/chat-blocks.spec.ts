// Blocking a player while their chat channel is open: their lines leave it, and
// an unblock brings them back, also those sent while they were blocked. Browser
// mock (src/lib/mock-blocks.ts).
import { expect, type Page, test } from "@playwright/test";

import { open, watch } from "./helpers";

const KIWI = "76561198000000001";

/** The viewer's block list after a change on titan.tf. */
const block = (page: Page, steamIds: string[]) =>
	page.evaluate((ids) => {
		(
			window as unknown as { blockPlayers: (list: string[]) => void }
		).blockPlayers(ids);
	}, steamIds);

test("a blocked player's lines leave the open channel, an unblock brings them back", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "chat", ["signed-in", "no-auto-update", "chat-blocked"]);
	await page.getByRole("button", { name: "Start chatting" }).click();
	const log = page.getByRole("log", { name: "Global messages" });
	const kiwi = log.getByText("joining", { exact: true });
	const rivet = log.getByText("upgrade crit resist before the tank");
	const mine = log.getByText("on my way, launching now");
	await expect(kiwi).toBeVisible();
	await expect(rivet).toHaveCount(0);

	await block(page, [KIWI]);
	await expect(kiwi).toHaveCount(0);
	await expect(rivet).toBeVisible();

	await block(page, []);
	await expect(kiwi).toBeVisible();
	await expect(rivet).toBeVisible();
	await expect(mine).toBeVisible();
	expect(problems).toEqual([]);
});
