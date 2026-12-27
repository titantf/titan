// A chat channel read on one device counts as read on another device of the
// same account (#2155), and a run of messages costs one save, not one each.
import { expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { routeDemoCdn } from "../fixtures";
import { type Api, openSession, runId } from "./helpers";

const SLOW = { timeout: 30_000 };
const PHONE = { height: 844, width: 390 };
const READS = "/api/chat/reads";
/** The button at the bottom: "33 new messages". */
const GO_DOWN = /new messages?$/;

const say = async (api: Api, message: string) => {
	const sent = await api.send("POST", "/api/chat/messages", {
		channel: "global",
		message,
	});
	expect(sent.status).toBe(201);
};

/** A browser that knew the site yesterday and has opened no channel since. */
const knewItYesterday = (page: Page) =>
	page.addInitScript(() => {
		if (!localStorage.getItem("hype.chat.reads")) {
			const since = new Date(Date.now() - 86_400_000).toISOString();
			localStorage.setItem(
				"hype.chat.reads",
				JSON.stringify({ reads: {}, since })
			);
		}
	});

async function openGlobal(page: Page, newest: string) {
	await page.goto("/chat?channel=global");
	await expect(
		page.getByText(newest).filter({ visible: true }).last()
	).toBeVisible(SLOW);
}

test("a channel read on the PC has no New messages line on the phone", async ({
	browser,
}) => {
	test.setTimeout(150_000);
	const other = await openSession(browser, "user2");
	const { context, page } = await openSession(browser, "user");
	const id = runId();
	await say(other.api, `first ${id}`);

	const saves: number[] = [];
	page.on("response", (response) => {
		if (new URL(response.url()).pathname === READS) {
			saves.push(response.status());
		}
	});
	await knewItYesterday(page);
	await openGlobal(page, `first ${id}`);
	// Not read anywhere yet: the line is there.
	const line = "[data-unread-divider]";
	await expect(page.locator(line)).toHaveCount(1);
	// The channel opens with one screen of lines; the others come in after it
	// without moving the line out of view (#2536).
	await expect(
		page.getByRole("log").filter({ has: page.locator(line) })
	).toHaveAttribute("aria-live", "polite", SLOW);
	await expect(page.locator(line)).toBeInViewport();
	// More than a screen is new: the list opens at the line, and the channel is
	// read once the player goes down to the newest message.
	const down = page.getByRole("button", { name: GO_DOWN });
	await down.click();
	await expect(down).toHaveCount(0);
	for (const word of ["second", "third", "fourth"]) {
		await say(other.api, `${word} ${id}`);
	}
	await expect(
		page.getByText(`fourth ${id}`).filter({ visible: true }).last()
	).toBeVisible(SLOW);
	await expect.poll(() => saves.length, SLOW).toBeGreaterThan(0);
	// Four messages were read: one save, or two when the last came just after.
	expect(saves.length).toBeLessThanOrEqual(2);
	expect(new Set(saves)).toEqual(new Set([200]));

	const phone = await browser.newContext({
		baseURL: BASE_URL,
		hasTouch: true,
		isMobile: true,
		// The sign-in only: this browser has marks of its own.
		storageState: { ...(await context.storageState()), origins: [] },
		viewport: PHONE,
	});
	const small = await phone.newPage();
	await routeDemoCdn(small);
	await knewItYesterday(small);
	await expect(async () => {
		await openGlobal(small, `fourth ${id}`);
		await expect(small.locator(line)).toHaveCount(0);
	}).toPass({ timeout: 60_000 });
	await phone.close();
});
