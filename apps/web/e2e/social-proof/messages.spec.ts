// Private messages with emojis and read ticks (#249), group chats and the
// guild chat (#1964): demo players only, one picture per theme and width.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { type Api, me, runId } from "../flows/helpers";
import { DESKTOP, PHONE, shoot as shootPage } from "../new-marks/kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	write,
} from "./kit";

/** The open guild `user2` owns (seed-demo/sections/guilds.ts). */
const GUILD = "IRON";
const GROUPS = "/api/social/group-chats";
const DIRECT = "/api/social/messages";
const GROUP_PAGE = /\/messages\/group\/[a-f0-9]{24}/u;
const READ_BY_ALL = "Read by everyone. Show who read it";

const shoot = (page: Page, name: string, at?: Locator) =>
	shootPage(page, name, [PHONE, DESKTOP], { at, suite: "social-proof" });

const say = (api: Api, path: string, text: string) =>
	write(api, "POST", path, { text });

/** Reads a chat up to its newest message, as its open page does. */
async function readAll(api: Api, chat: string): Promise<void> {
	const { body, status } = await api.get<{ items: { seq: number }[] }>(chat);
	expect(status).toBe(200);
	await write(api, "PUT", `${chat}/read`, { seq: body.items[0]?.seq });
}

/** Types in the message box and sends it. */
async function send({ page, press }: Screen, text: string): Promise<void> {
	await page.getByPlaceholder("Write a message").fill(text);
	await press(page.getByRole("button", { name: "Send message" }));
	await expect(page.getByRole("log").getByText(text)).toBeVisible(SLOW);
}

test("private messages show one tick when sent and two when read (#249)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const writer = await openScreen(browser, "user", "desktop");
	const reader = await openScreen(browser, "user2", "desktop");
	const to = (await me(reader.api)).profile.steamId;
	const from = (await me(writer.api)).profile.steamId;
	const { page } = writer;

	await say(writer.api, `${DIRECT}/${to}`, "Up for a Mannhattan run tonight?");
	await say(reader.api, `${DIRECT}/${from}`, "Sure, after eight 👍");
	await say(writer.api, `${DIRECT}/${to}`, "Great, I bring the Medic 💉");
	await readAll(reader.api, `${DIRECT}/${from}`);

	await page.goto(`/messages/${to}`);
	const log = page.getByRole("log");
	const sent = log.getByLabel("Sent", { exact: true });
	await expect(log.getByLabel("Read", { exact: true }).first()).toBeVisible(
		SLOW
	);
	const last = `See you at eight ${runId()}`;
	await send(writer, last);
	await expect(sent).toBeVisible(SLOW);
	await shoot(page, "private-messages");

	// The other player opens it: the tick changes on the page that is open.
	await reader.page.goto(`/messages/${from}`);
	await expect(reader.page.getByRole("log").getByText(last)).toBeVisible(SLOW);
	await expect(sent).toHaveCount(0, SLOW);

	await page.goto("/settings/privacy");
	const setting = page.getByText("Read ticks", { exact: true }).first();
	await expect(setting).toBeVisible(SLOW);
	await shoot(page, "read-ticks-setting", setting);
});

test("a conversation goes back to its newest message (#6671)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const writer = await openScreen(browser, "user", "desktop");
	const other = await openScreen(browser, "user2", "desktop");
	const to = (await me(other.api)).profile.steamId;
	const from = (await me(writer.api)).profile.steamId;
	const { page } = writer;
	// Long enough that the list scrolls, whatever was written before.
	const tall = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n");
	await say(writer.api, `${DIRECT}/${to}`, tall);

	await page.goto(`/messages/${to}`);
	const log = page.getByRole("log");
	const jump = page.getByRole("button", { name: "Jump to latest" });
	// Again until the button shows: a page may not listen to scrolling at once.
	const scrollUp = () =>
		expect(async () => {
			await page.getByRole("region", { name: "Messages with" }).hover();
			await page.mouse.wheel(0, -800);
			await expect(jump).toBeVisible({ timeout: 2000 });
		}).toPass(SLOW);
	await scrollUp();

	// A message of the other player leaves the place alone and is counted.
	const theirs = `Are you there? ${runId()}`;
	await say(other.api, `${DIRECT}/${from}`, theirs);
	const fresh = page.getByRole("button", { name: "1 new message" });
	await expect(fresh).toBeVisible(SLOW);
	await expect(log.getByText(theirs)).not.toBeInViewport();
	await fresh.click();
	await expect(log.getByText(theirs)).toBeInViewport(SLOW);
	await expect(fresh).toHaveCount(0);

	// An own message goes there by itself.
	await scrollUp();
	const mine = `Yes, I am ${runId()}`;
	await send(writer, mine);
	await expect(log.getByText(mine)).toBeInViewport(SLOW);
	await expect(jump).toHaveCount(0);

	await scrollUp();
	await shoot(page, "private-messages-jump");
});

test("a group, from the first invite to a removed player (#1964)", async ({
	browser,
}) => {
	test.setTimeout(420_000);
	onlyLocal();
	const owner = await openScreen(browser, "user", "desktop");
	const friend = await openScreen(browser, "user2", "desktop");
	const invited = await openScreen(browser, "modNew", "phone");
	const { page } = owner;
	const friendIs = await me(friend.api);
	const invitedIs = await me(invited.api);
	const name = `Tour night ${runId()}`;
	// Only friends may write to this player, so the group has to ask first.
	await write(invited.api, "PATCH", "/api/core/player-settings", {
		privateMessages: "friends",
	});

	await page.goto("/messages");
	const dialog = page.getByRole("dialog", { name: "New group" });
	await pressToOpen(
		owner,
		page.getByRole("button", { name: "New group" }).first(),
		dialog
	);
	await dialog.getByLabel("Name", { exact: true }).fill(name);
	const search = dialog.getByLabel("Search for a player");
	for (const { user } of [friendIs, invitedIs]) {
		await search.fill(user.name);
		await dialog
			.getByRole("region", { name: "Players found" })
			.getByRole("listitem")
			.filter({ hasText: user.name })
			.first()
			.getByRole("checkbox")
			.click(SLOW);
		await expect(
			dialog.getByRole("button", { name: `Remove ${user.name}` })
		).toBeVisible();
	}
	await search.fill("");
	await shoot(page, "group-new");
	await dialog.getByRole("button", { name: "Start group" }).click();
	await page.waitForURL(GROUP_PAGE, SLOW);
	const id = new URL(page.url()).pathname.split("/").at(-1) ?? "";
	const chat = `${GROUPS}/${id}`;

	// The invite waits in the list of chats.
	await invited.page.goto("/messages");
	const accept = invited.page
		.getByRole("button", { name: `Accept the invite to ${name}` })
		.first();
	await expect(accept).toBeVisible(SLOW);
	await shoot(invited.page, "group-invite");
	await invited.press(accept);
	await invited.page.waitForURL(GROUP_PAGE, SLOW);

	await send(owner, "Two Cities at nine, who is in?");
	await say(friend.api, `${chat}/messages`, "Me! I take Heavy 💪");
	await say(invited.api, `${chat}/messages`, "Engineer here 🔧");
	await send(owner, "Perfect, see you there 🎉");
	await readAll(friend.api, chat);
	await readAll(invited.api, chat);
	const ticks = page.getByRole("button", { name: READ_BY_ALL }).last();
	await expect(ticks).toBeVisible(SLOW);
	await shoot(page, "group-chat");
	const readBy = page.getByRole("dialog", { name: "Read by" });
	await pressToOpen(owner, ticks, readBy);
	await expect(readBy.getByText(friendIs.user.name).first()).toBeVisible(SLOW);
	await shoot(page, "group-read-by");

	// Removed with the page open: the chat goes from the screen at once.
	const listens = friend.page.waitForResponse(
		(answer) => answer.url().endsWith(`${chat}/typing`) && answer.ok(),
		SLOW
	);
	await friend.page.goto(`/messages/group/${id}`);
	await expect(friend.page.getByRole("log")).toBeVisible(SLOW);
	await listens;
	await write(
		owner.api,
		"DELETE",
		`${chat}/members/${friendIs.profile.steamId}`
	);
	await expect(friend.page.getByText("You are not in this chat")).toBeVisible(
		SLOW
	);
	await expect(friend.page.getByText("Two Cities at nine")).toHaveCount(0);
	expect((await friend.api.get(chat)).status).toBe(404);
	await shoot(friend.page, "group-removed");
});

test("the members of a guild have a chat (#1964)", async ({ browser }) => {
	test.setTimeout(300_000);
	onlyLocal();
	const leader = await openScreen(browser, "user2", "desktop");
	const member = await openScreen(browser, "admin", "desktop");
	const outsider = await openScreen(browser, "user", "desktop");
	const joined = await member.api.send("POST", `/api/guilds/${GUILD}/join`);
	expect([200, 201, 409]).toContain(joined.status);

	const { page } = leader;
	await page.goto("/messages/guild");
	await send(leader, "Guild run on Saturday at eight 🚀");
	await say(member.api, `${GROUPS}/guild/messages`, "Count me in!");
	const answer = "I can bring the Medic";
	await say(member.api, `${GROUPS}/guild/messages`, answer);
	await expect(page.getByRole("log").getByText(answer)).toBeVisible(SLOW);
	await send(leader, "Good, we start on Decoy");
	await shoot(page, "guild-chat");

	// A member of another guild has that guild's chat, without these messages.
	await outsider.page.goto("/messages/guild");
	await expect(outsider.page.getByPlaceholder("Write a message")).toBeVisible(
		SLOW
	);
	await expect(outsider.page.getByText("Guild run on Saturday")).toHaveCount(0);
});
