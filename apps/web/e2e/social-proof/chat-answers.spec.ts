// Chats and replies when an answer is lost or somebody else was first, on a
// desktop and a phone, with pictures: a message sent again after a look at
// another chat (#5314) and a reply that is deleted already (#5316). Made-up
// players only.
import { expect, type Page } from "@playwright/test";

import { runId } from "../flows/helpers";
import { newReply, newThread, pick, replyRow, threadPath } from "./forum-kit";
import { type Screen, SLOW, write } from "./kit";
import { loseNextAnswer, UNKNOWN, walk } from "./lost-answer";
import { otherPlayer } from "./other-player";

const DIRECT = "/api/social/messages";

/** Goes there as a link does: what the page remembers stays. */
async function goInside(page: Page, path: string): Promise<void> {
	await page.evaluate((href) => {
		const { next } = window as unknown as {
			next: { router: { push: (to: string) => void } };
		};
		next.router.push(href);
	}, path);
	await page.waitForURL(`**${path}`, SLOW);
}

const boxOf = (page: Page, name: string) =>
	page.getByLabel(`Message to ${name}`, { exact: true });

/** Presses Send, which is there once the page runs and the box has words. */
const pressSend = ({ page, press }: Screen) =>
	press(page.getByRole("button", { name: "Send message" }));

/** Types once the page runs: the Send button is its answer to the words. */
async function writeIn(screen: Screen, name: string, text: string) {
	const { page } = screen;
	await expect(async () => {
		await boxOf(page, name).fill("");
		await boxOf(page, name).fill(text);
		await expect(
			page.getByRole("button", { name: "Send message" })
		).toBeVisible({ timeout: 2000 });
	}).toPass(SLOW);
}

walk(
	"a message with a lost answer is there once, also after another chat",
	"user",
	async (screen, width) => {
		const { api, page } = screen;
		const first = await otherPlayer(screen, "user2");
		const second = await otherPlayer(screen, "admin");
		// The desktop and the phone can start in the same millisecond.
		const run = `${runId()} ${width}`;
		const words = `Mannhattan at nine ${run}`;
		const chat = `${DIRECT}/${first.profile.steamId}`;
		const log = page.getByRole("log");

		await page.goto(`/messages/${first.profile.steamId}`);
		await writeIn(screen, first.user.name, words);
		await loseNextAnswer(page, chat);
		await pressSend(screen);
		await expect(page.getByText(UNKNOWN).first()).toBeVisible(SLOW);
		await expect(boxOf(page, first.user.name)).toHaveValue(words, SLOW);
		await screen.shoot("5314-no-answer");

		// Another chat, and a message there that does arrive.
		await goInside(page, `/messages/${second.profile.steamId}`);
		await writeIn(screen, second.user.name, `Are you in ${run}`);
		await pressSend(screen);
		await expect(log.getByText(`Are you in ${run}`)).toBeVisible(SLOW);

		await goInside(page, `/messages/${first.profile.steamId}`);
		await expect(boxOf(page, first.user.name)).toHaveValue(words, SLOW);
		await pressSend(screen);
		await expect(boxOf(page, first.user.name)).toHaveValue("", SLOW);
		await expect(log.getByText(words)).toHaveCount(1, SLOW);
		await screen.shoot("5314-sent-once");
		const sent = await api.get<{ items: { text: string }[] }>(chat);
		expect(sent.body.items.filter(({ text }) => text === words)).toHaveLength(
			1
		);
	}
);

walk(
	"a reply that is deleted already goes without an error",
	"user",
	async (screen, width) => {
		const { api, page, press } = screen;
		const look = { ...screen, width };
		const thread = await newThread(api, `Best sniper spot ${runId()}`);
		const reply = await newReply(api, thread, "Behind the last pillar.");
		await page.goto(threadPath(thread));
		await expect(replyRow(look, reply)).toBeVisible(SLOW);
		await pick(look, reply, "Delete");
		const ask = page.getByRole("alertdialog", { name: "Delete comment?" });
		await expect(ask).toBeVisible(SLOW);

		// The same player deletes it on another device first.
		await write(api, "DELETE", `/api/forum/comments/${reply}`);
		await press(ask.getByRole("button", { exact: true, name: "Delete" }));
		await expect(page.getByText("Comment deleted").first()).toBeVisible(SLOW);
		await expect(replyRow(look, reply)).toHaveCount(0, SLOW);
		await screen.shoot("5316-gone");
	}
);
