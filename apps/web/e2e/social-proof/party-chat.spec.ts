// The chat of a party (titantf/titan#2202): the leader writes on a desktop,
// the member sees it on a phone, in the drawer of the party bar, and answers.
import { expect, type Locator, test } from "@playwright/test";

import { me, runId } from "../flows/helpers";
import { onlyLocal, openScreen, pressToOpen, SLOW, write } from "./kit";

const PARTY = "/api/servers/party";
const CHAT = /^Chat/;
const OPEN_PARTY = /^Open your party/;
const NEW_MESSAGE = /^Open your party, 1 new message$/;

const boxOf = (within: Locator) => within.getByLabel("Message to your party");

test("a party talks on a desktop and a phone (#2202)", async ({ browser }) => {
	test.setTimeout(240_000);
	onlyLocal();
	const run = runId();
	const hello = `Two more and we go ${run}`;
	const answer = `Ready in a minute ${run}`;

	// Not the players of party-invite.spec.ts, which runs at the same time.
	const desktop = await openScreen(browser, "mod", "desktop");
	const phone = await openScreen(browser, "admin", "phone");
	const guest = await me(phone.api);
	for (const { api } of [desktop, phone]) {
		await api.send("POST", `${PARTY}/leave`);
	}
	const { party } = await write<{ party: { code: string } }>(
		desktop.api,
		"POST",
		PARTY,
		{}
	);
	await write(phone.api, "POST", `${PARTY}/join`, { code: party.code });

	// 1. The leader sees who came, and writes.
	await desktop.page.goto("/servers");
	const panel = desktop.page.locator("[data-party-panel]");
	await expect(panel).toBeVisible(SLOW);
	if (await panel.getByRole("tab", { name: CHAT }).isVisible()) {
		await pressToOpen(
			desktop,
			panel.getByRole("tab", { name: CHAT }),
			boxOf(panel)
		);
	}
	// The chat loads once it is on screen; it stands under the stage.
	await boxOf(panel).scrollIntoViewIfNeeded();
	const lines = panel.getByRole("log");
	await expect(
		lines
			.getByRole("paragraph")
			.filter({ hasText: `${guest.user.name} joined` })
	).toBeVisible(SLOW);
	await boxOf(panel).fill(hello);
	await desktop.press(panel.getByRole("button", { name: "Send message" }));
	await expect(lines.getByText(hello)).toHaveCount(1, SLOW);
	await expect(boxOf(panel)).toHaveValue("");

	// 2. The member finds it in the bar's drawer, on any page.
	const { page } = phone;
	await page.goto("/contracts");
	await expect(page.getByRole("button", { name: NEW_MESSAGE })).toBeVisible(
		SLOW
	);
	await phone.shoot("party-chat-bar");
	const drawer = page.getByRole("dialog");
	const chat = drawer.getByRole("tab", { name: CHAT });
	await pressToOpen(
		phone,
		page.getByRole("button", { name: OPEN_PARTY }),
		chat
	);
	await pressToOpen(phone, chat, boxOf(drawer));
	await expect(drawer.getByText(hello)).toBeVisible(SLOW);
	await boxOf(drawer).fill(answer);
	await phone.press(drawer.getByRole("button", { name: "Send message" }));
	await expect(drawer.getByText(answer)).toBeVisible(SLOW);
	await phone.shoot("party-chat");

	// 3. The leader sees the answer without a refresh.
	await expect(lines.getByText(answer)).toBeVisible(SLOW);
	await panel.scrollIntoViewIfNeeded();
	await desktop.shoot("party-chat");

	// 4. What is read stays read after a refresh.
	await page.reload();
	await expect(
		page.getByRole("button", { exact: true, name: "Open your party" })
	).toBeVisible(SLOW);

	// 5. Out of the party, the member reads nothing more.
	await write(phone.api, "POST", `${PARTY}/leave`);
	expect((await phone.api.get(`${PARTY}/chat`)).status).toBeGreaterThan(399);
	await expect(
		lines.getByRole("paragraph").filter({ hasText: `${guest.user.name} left` })
	).toBeVisible(SLOW);
	await write(desktop.api, "POST", `${PARTY}/leave`);
	await phone.context.close();
	await desktop.context.close();
});
