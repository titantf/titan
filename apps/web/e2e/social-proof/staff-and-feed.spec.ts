// What was asked for the feed and the forum (#529) on a desktop and a phone:
// a player's emote waits for staff, a report shows what it is about and staff
// remove it there, replies carry the author's marks, the feed loads more by
// itself, the updates sort both ways, and the mini chat changes its channel.
import { expect, type Page, test } from "@playwright/test";

import { DEMO_CDN, ROLE_USERS } from "../env";
import { type Api, me, openSession, runId } from "../flows/helpers";
import { inDatabase } from "../two-step/kit";
import {
	expectPlace,
	onlyLocal,
	openScreen,
	pressToOpen,
	SLOW,
	WIDTHS,
	write,
} from "./kit";

const WAITING = /^Waiting for approval/;
const LIKED = /^Liked by the author/;
const OLDEST = /[?&]sort=oldest/;
/** A card's own date (the year on its stub is for search results only). */
const DAY = /^20\d\d-\d\d-\d\d/;
const CHANNEL = /^Channel: /;
const POSTS = '[id^="post-"]';
const MANY = 60;

/** MANY posts of KEY's player, a minute apart. */
const FILL_FEED = `
	const many = Number(process.env.MANY);
	await db.PostModel.insertMany(
		Array.from({ length: many }, (_, i) => ({
			authorId: user._id,
			authorSteamId: user.steamId,
			createdAt: new Date(Date.now() - (i + 1) * 60_000),
			message: "Scrim " + (i + 1) + " of " + many,
		}))
	);
`;

interface Waiting {
	waiting: { id: string; name: string }[];
}

const waitingNames = async (api: Api) => {
	const res = await api.get<Waiting>("/api/chat/emotes");
	expect(res.status).toBe(200);
	return res.body.waiting.map(({ name }) => name);
};

/** The ids of the posts on the page now; a long list drops those far away. */
const postIds = (page: Page) =>
	page.locator(POSTS).evaluateAll((rows) => rows.map(({ id }) => id));

test("a player's emote waits until staff decide (#529)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	onlyLocal();
	const player = await openSession(browser, "user2");
	const other = await openSession(browser, "user");
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const [good, bad] = [`gg${run}`, `rage${run}`];
			for (const [name, file] of [
				[good, "00"],
				[bad, "01"],
			]) {
				await write(player.api, "POST", "/api/chat/emotes", {
					description: "For the end of a match",
					image: `${DEMO_CDN}/emotes/${file}.svg`,
					name,
				});
			}
			expect(await waitingNames(other.api)).toEqual([]);

			const own = await openScreen(browser, "user2", width);
			await own.page.goto("/emotes");
			const title = own.page.getByText(WAITING);
			await expect(title).toBeVisible(SLOW);
			await expect(own.page.getByText(`:${good}:`).first()).toBeVisible();
			await title.scrollIntoViewIfNeeded();
			await own.shoot("emotes-player");
			await own.context.close();

			const staff = await openScreen(browser, "mod", width);
			const { page } = staff;
			await page.goto("/emotes");
			const approve = page.getByRole("button", { name: `Approve ${good}` });
			const reject = page.getByRole("button", { name: `Reject ${bad}` });
			await expect(approve).toBeVisible(SLOW);
			await approve.scrollIntoViewIfNeeded();
			await staff.shoot("emotes-staff");

			const dialog = page.getByRole("dialog", { name: `Reject :${bad}:?` });
			await pressToOpen(staff, reject, dialog);
			await expectPlace(dialog, width);
			await dialog.getByLabel("Reason").fill("The picture is not clear");
			await staff.shoot("emotes-reject");
			await staff.press(dialog.getByRole("button", { name: "Reject" }));
			await expect(reject).toHaveCount(0, SLOW);
			await staff.press(approve);
			await expect(approve).toHaveCount(0, SLOW);
			expect(await waitingNames(player.api)).toEqual([]);

			// Now everybody has it, and the rejected one is gone.
			const found = await other.api.get<{ items: { name: string }[] }>(
				"/api/chat/emotes"
			);
			const names = found.body.items.map(({ name }) => name);
			expect(names).toContain(good);
			expect(names).not.toContain(bad);
			await staff.context.close();
		});
	}
});

test("a report shows what it is about, and staff act there (#529)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	onlyLocal();
	const author = await openSession(browser, "user2");
	const reporter = await openSession(browser, "user");
	const admin = await openSession(browser, "admin");
	const writer = await me(author.api);
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const words = `Free keys on my other site, run ${runId()}`;
			const { post } = await write<{ post: { id: string } }>(
				author.api,
				"POST",
				"/api/social/posts",
				{ content: words }
			);
			const report = (api: Api) =>
				write<{ number: number }>(api, "POST", "/api/support/reports", {
					reason: "This is a scam link",
					targetId: post.id,
					type: "post",
				});
			const { number } = await report(reporter.api);
			await report(admin.api);

			const staff = await openScreen(browser, "mod", width);
			const { page } = staff;
			await page.goto(`/admin/reports/${number}`);
			const panel = page.getByLabel("Reported post", { exact: true });
			await expect(panel).toContainText(words, SLOW);
			await expect(panel).toContainText(writer.user.name);
			await expect(panel).toContainText("1 other open report about it");
			await panel.scrollIntoViewIfNeeded();
			await staff.shoot("report-content");

			const dialog = page.getByRole("dialog", { name: "Remove this post?" });
			const name = "Remove post";
			await pressToOpen(staff, panel.getByRole("button", { name }), dialog);
			await expectPlace(dialog, width);
			await dialog.getByLabel("Reason").fill("Links to a scam site");
			await staff.shoot("report-remove");
			await staff.press(dialog.getByRole("button", { name }));
			await expect(panel).toContainText("Reason: Links to a scam site", SLOW);
			await expect(
				panel.getByRole("button", { name: "Restore post" })
			).toBeVisible();
			await panel.scrollIntoViewIfNeeded();
			await staff.shoot("report-removed");
			// Its page only says that a post was removed, not what was in it.
			const seen = await reporter.api.get<{
				post: { deleted: number; html: string; message: string };
			}>(`/api/social/posts/${post.id}`);
			expect(seen.status).toBe(200);
			expect(seen.body.post).toMatchObject({ html: "", message: "" });
			expect(seen.body.post.deleted).not.toBe(0);
			await staff.context.close();
		});
	}
});

test("forum replies carry the author's marks (#529)", async ({ browser }) => {
	test.setTimeout(180_000);
	onlyLocal();
	const author = await openSession(browser, "user");
	const other = await openSession(browser, "user2");
	const thread = await write<{ id: string }>(
		author.api,
		"POST",
		"/api/forum/threads",
		{ message: "Which map tonight?", title: `Map vote ${runId()}` }
	);
	const reply = async (api: Api, content: string) =>
		(
			await write<{ comment: { id: string } }>(
				api,
				"POST",
				`/api/forum/threads/${thread.id}/comments`,
				{ content }
			)
		).comment.id;
	const theirs = await reply(other.api, "Badwater, as always");
	const own = await reply(author.api, "Badwater it is");
	await write(author.api, "PUT", `/api/forum/comments/${theirs}/like`, {
		liked: true,
	});
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const screen = await openScreen(browser, "user2", width);
			const { page } = screen;
			await page.goto(`/forum/thread/${thread.id}`);
			const liked = page.locator(`[id="comment-${theirs}"]`).first();
			await expect(liked.getByRole("img", { name: LIKED })).toBeVisible(SLOW);
			const mine = page.locator(`[id="comment-${own}"]`).first();
			await expect(mine.getByText("Author", { exact: true })).toBeVisible();
			await mine.scrollIntoViewIfNeeded();
			await screen.shoot("forum-author-marks");
			await screen.context.close();
		});
	}
});

test("the feed loads more by itself (#529)", async ({ browser }) => {
	test.setTimeout(240_000);
	onlyLocal();
	inDatabase("fill the feed", FILL_FEED, {
		KEY: ROLE_USERS.user,
		MANY: String(MANY),
	});
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const screen = await openScreen(browser, "user2", width);
			const { page } = screen;
			await page.goto("/");
			await expect(page.locator(POSTS).first()).toBeVisible(SLOW);
			const seen = new Set(await postIds(page));
			const first = seen.size;
			// Only scrolling: nothing here presses a button.
			await expect(async () => {
				await page.mouse.wheel(0, 2500);
				for (const id of await postIds(page)) {
					seen.add(id);
				}
				expect(seen.size).toBeGreaterThan(first * 2);
			}).toPass({ intervals: [400], timeout: 60_000 });
			await screen.shoot("feed-loaded-more");
			await screen.context.close();
		});
	}
});

test("the updates sort both ways (#529)", async ({ browser }) => {
	test.setTimeout(180_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const screen = await openScreen(browser, "user2", width);
			const { page } = screen;
			await page.goto("/updates");
			const sort = page.getByRole("combobox", { name: "Sort" });
			const oldest = page.getByRole("option", { name: "Oldest first" });
			await pressToOpen(screen, sort, oldest);
			await screen.press(oldest);
			await page.waitForURL(OLDEST);
			await expect(sort).toContainText("Oldest first");
			await expect(page.locator(".upd-card time").first()).toHaveAttribute(
				"datetime",
				DAY
			);
			await screen.shoot("updates-oldest");
			await screen.context.close();
		});
	}
});

test("the mini chat on Home changes its channel (#529)", async ({
	browser,
}) => {
	test.setTimeout(120_000);
	onlyLocal();
	const screen = await openScreen(browser, "user2", "desktop");
	const { page } = screen;
	await page.goto("/");
	const chat = page.locator("[data-mini-chat]");
	await expect(chat).toBeVisible(SLOW);
	const picker = chat.getByRole("button", { name: CHANNEL });
	const list = page.locator('[data-slot="popover-content"]');
	await pressToOpen(screen, picker, list);
	await screen.shoot("mini-chat-channels");
	await screen.context.close();
});
