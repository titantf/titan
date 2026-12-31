// Private messages, the guild chat and groups on the Chat page (#2034),
// against the browser mock's made-up chats (src/site/mock-messages.ts).
// SHOTS_DIR saves screenshots for the issue.
import { expect, type Page, test } from "@playwright/test";

import { open, seriousViolations, watch } from "./helpers";

const MOCKS = ["no-auto-update", "signed-in", "messages"];
const MEDIC = "76561198000000002";
const PUSHER = "76561198000000003";
const GROUP = "65f0a1b2c3d4e5f6a7b8c9d0";
const shots = process.env.SHOTS_DIR;

const row = (page: Page, name: string) =>
	page.locator("[data-chat-player]", { hasText: name });
const box = (page: Page, name: string) =>
	page.getByRole("textbox", { name: `Message to ${name}` });

/** What other players do meanwhile. */
const others = (page: Page, detail: Record<string, string>) =>
	page.evaluate(
		(what) =>
			window.dispatchEvent(new CustomEvent("mock:chats", { detail: what })),
		detail
	);

test("the list has the guild, groups, invites and players", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "chat", MOCKS);
	await expect(row(page, "Copper Crows")).toBeVisible();
	await expect(row(page, "Upward crew")).toBeVisible();
	await expect(row(page, "Medic Main")).toContainText("Ready at eight.");
	await expect(row(page, "Medic Main")).toContainText("2 unread");
	await expect(page.getByText("Payload night")).toBeVisible();
	expect(await seriousViolations(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test("the smallest window has whole server names and nothing too wide", async ({
	page,
}) => {
	await page.setViewportSize({ height: 600, width: 900 });
	await open(page, "chat", MOCKS);
	await expect(row(page, "Copper Crows")).toBeVisible();
	const list = page.getByRole("navigation", { name: "Chat channels" });
	const names = list.locator("[data-chat-channel] span[title]");
	expect(await names.count()).toBeGreaterThan(1);
	// A name may only be cut when it has the whole line for itself.
	const cut = await names.evaluateAll((all) =>
		all
			.filter(
				(name) =>
					name.scrollWidth > name.clientWidth &&
					name.clientWidth < (name.parentElement?.clientWidth ?? 0) - 1
			)
			.map((name) => name.textContent)
	);
	expect(cut).toEqual([]);
	// The time is short, so a chat of twelve letters is whole beside it (#6004).
	for (const chat of ["Copper Crows", "Upward crew", "Medic Main"]) {
		const missing = await row(page, chat)
			.getByText(chat, { exact: true })
			.evaluate((name) => name.scrollWidth - name.clientWidth);
		expect(missing, chat).toBeLessThanOrEqual(0);
	}
	const tooWide = await list
		.locator(":scope > div")
		.last()
		.evaluate((pane) => pane.scrollWidth - pane.clientWidth);
	expect(tooWide).toBe(0);
	await expect(page.getByRole("button", { name: "New group" })).toBeVisible();
});

test("a player's chat opens beside the list, is read and answered", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "chat", MOCKS);
	await row(page, "Medic Main").click();
	await expect(page).toHaveURL(new RegExp(`#chat/messages/${MEDIC}$`, "u"));
	await expect(page.getByRole("log")).toContainText("I bring the Kritzkrieg.");
	await expect(row(page, "Medic Main")).not.toContainText("unread");
	await box(page, "Medic Main").fill("On my way.");
	await page.keyboard.press("Enter");
	await expect(page.getByRole("log")).toContainText("On my way.");
	await expect(row(page, "Medic Main")).toContainText("On my way.");
	expect(await seriousViolations(page)).toEqual([]);
	expect(problems).toEqual([]);
});

test("a new chat starts with a picked player", async ({ page }) => {
	await open(page, "chat", MOCKS);
	await page.getByRole("button", { name: "New message" }).click();
	const dialog = page.getByRole("dialog", { name: "New message" });
	await dialog.getByText("Demo Dan").click();
	await expect(dialog).toHaveCount(0);
	await box(page, "Demo Dan").fill("Hello!");
	await page.keyboard.press("Enter");
	// The guild's row has a message of the same player.
	await expect(
		page.locator("[data-chat-player]", { hasText: "You: Hello!" })
	).toContainText("Demo Dan");
});

test("a message arrives while the live connection is down", async ({
	page,
}) => {
	await open(page, `chat/messages/${MEDIC}`, MOCKS);
	await expect(page.getByRole("log")).toContainText("Ready at eight.");
	await others(page, { from: MEDIC, text: "Where are you?" });
	await expect(page.getByRole("log")).toContainText("Where are you?", {
		timeout: 30_000,
	});
});

test("a removed player loses the open chat and its messages", async ({
	page,
}) => {
	await open(page, `chat/messages/group/${GROUP}`, MOCKS);
	await expect(page.getByRole("log")).toContainText("Same team as last week?");
	await others(page, { kick: GROUP });
	await expect(page.getByText("You are not in this chat")).toBeVisible({
		timeout: 30_000,
	});
	await expect(page.getByText("Same team as last week?")).toHaveCount(0);
	await expect(row(page, "Upward crew")).toHaveCount(0);
});

test("the chat of a group the player is not in stays shut", async ({
	page,
}) => {
	await open(page, "chat/messages/group/65f0a1b2c3d4e5f6a7b8c9ff", MOCKS);
	await expect(page.getByText("You are not in this chat")).toBeVisible();
	await page.getByRole("button", { name: "Back to messages" }).last().click();
	await expect(page).toHaveURL(/#chat$/u);
});

test("a player who blocked the viewer cannot be written to", async ({
	page,
}) => {
	await open(page, `chat/messages/${PUSHER}`, MOCKS);
	await expect(
		page.getByText("You cannot write to Payload Pusher: they blocked you.")
	).toBeVisible();
	await expect(box(page, "Payload Pusher")).toHaveCount(0);
});

test("a declined invite goes away, an accepted one opens", async ({ page }) => {
	await open(page, "chat", MOCKS);
	await page
		.getByRole("button", { name: "Decline the invite to Payload night" })
		.click();
	await expect(page.getByText("Payload night")).toHaveCount(0);
	await expect(row(page, "Payload night")).toHaveCount(0);

	await page.goto("about:blank");
	await open(page, "chat", MOCKS);
	await page
		.getByRole("button", { name: "Accept the invite to Payload night" })
		.click();
	await expect(row(page, "Payload night")).toBeVisible();
});

test("signing out closes the chat and clears it", async ({ page }) => {
	await open(page, `chat/messages/${MEDIC}`, MOCKS);
	await expect(page.getByRole("log")).toContainText("Ready at eight.");
	await page.getByRole("button", { name: /^Account menu/u }).click();
	await page.getByRole("menuitem", { name: "Sign out" }).click();
	await expect(page.getByRole("log")).toHaveCount(0);
	await expect(page.getByText("Ready at eight.")).toHaveCount(0);
	await expect(page.locator("[data-chat-player]")).toHaveCount(0);
});

test("a message notification opens its chat in the launcher", async ({
	page,
}) => {
	await open(page, "home", [...MOCKS, "notice-message"]);
	await expect(page).toHaveURL(new RegExp(`#chat/messages/${MEDIC}$`, "u"));
	await expect(page.getByRole("log")).toContainText("Ready at eight.");
	await expect(page.locator("[data-mock-site]")).toHaveCount(0);
});

test("chats and messages have the launcher's right-click menu", async ({
	page,
}) => {
	const problems = watch(page);
	await open(page, "chat", MOCKS);
	await row(page, "Medic Main").click({ button: "right" });
	await expect(page.getByRole("menuitem", { name: "Open chat" })).toBeVisible();
	expect(await seriousViolations(page, "[role='menu']")).toEqual([]);
	await page.getByRole("menuitem", { name: "Open chat" }).click();
	await page
		.getByRole("log")
		.getByText("Ready at eight.")
		.click({ button: "right" });
	await expect(page.getByRole("menuitem", { name: /^Copy/u })).toBeVisible();
	expect(problems).toEqual([]);
});

test("an officer removes a message of the guild chat", async ({ page }) => {
	await open(page, "chat/messages/guild", MOCKS);
	const line = page.getByRole("log").getByText("who has stickies?");
	await line.click({ button: "right" });
	await page.getByRole("menuitem", { name: /Remove/u }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: /Remove/u })
		.click();
	await expect(line).toHaveCount(0);
});

test("a small window shows the list or the chat, with a way back", async ({
	page,
}) => {
	await page.setViewportSize({ height: 860, width: 520 });
	await open(page, `chat/messages/${MEDIC}`, MOCKS);
	await expect(page.getByRole("log")).toBeVisible();
	await expect(row(page, "Copper Crows")).toBeHidden();
	await page.getByRole("button", { name: "Back to messages" }).click();
	await expect(row(page, "Copper Crows")).toBeVisible();
	await expect(page.getByRole("log")).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
	test(`the private chats read well (${theme})`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: theme });
		for (const [size, viewport] of [
			["small", { height: 600, width: 900 }],
			["large", { height: 900, width: 1440 }],
		] as const) {
			await page.setViewportSize(viewport);
			for (const chat of [MEDIC, "guild", `group/${GROUP}`]) {
				await open(page, `chat/messages/${chat}`, MOCKS);
				await expect(page.getByRole("log")).toBeVisible();
				await expect(row(page, "Copper Crows")).toBeVisible();
				expect(await seriousViolations(page)).toEqual([]);
				if (shots) {
					const name = `${chat.split("/")[0]}-${size}-${theme}.png`;
					await page.screenshot({ path: `${shots}/chat-${name}` });
				}
				await page.goto("about:blank");
			}
		}
	});
}
