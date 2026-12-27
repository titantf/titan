// Replies to replies in the forum (#224) on a desktop and a phone: each reply
// has a page with what it answers above it and its own answers below, the
// player who was answered is told, and a long thread still sorts and loads
// more.
import { expect, type Page, test } from "@playwright/test";

import { ROLE_USERS, type SessionRole } from "../env";
import { type Api, openSession, runId } from "../flows/helpers";
import { inDatabase } from "../two-step/kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	pressUntil,
	type Screen,
	SLOW,
	SOON,
	WIDTHS,
	type Width,
	write,
} from "./kit";

const REPLY_TO = /^Reply to /;
const NEWEST = /[?&]sort=newest/;
const TOP = /[?&]sort=top/;
const MANY = 55;
/** One page of top-level replies (COMMENTS_PAGE_SIZE). */
const PAGE = 50;
const LIKED = 20;

/** MANY answers of KEY's player to THREAD_ID, a minute apart. */
const FILL_THREAD = `
	const { ObjectId } = db.mongoose.Types;
	const threadId = new ObjectId(process.env.THREAD_ID);
	const many = Number(process.env.MANY);
	const start = Date.now() - (many + 5) * 60_000;
	await db.ForumCommentModel.insertMany(
		Array.from({ length: many }, (_, i) => ({
			authorId: user._id,
			createdAt: new Date(start + i * 60_000),
			likeCount: i + 1 === Number(process.env.LIKED) ? 9 : 0,
			message: "Answer " + (i + 1) + " of " + many,
			steamId: user.steamId,
			threadId,
		}))
	);
	await db.ForumThreadModel.updateOne(
		{ _id: threadId },
		{ $inc: { commentCount: many } }
	);
`;

interface Reply {
	id: string;
	inReplyTo: string | null;
	parentId: string | null;
	replies: Reply[];
}
interface Replies {
	items: Reply[];
	nextCursor: string | null;
	total: number;
}
interface Notice {
	message: string;
	type: string;
}

const answer = (n: number) => `Answer ${n} of ${MANY}`;

const newThread = async (api: Api, title: string) =>
	(
		await write<{ id: string }>(api, "POST", "/api/forum/threads", {
			message: "Which map should the next cup start with?",
			title,
		})
	).id;

const newReply = async (
	api: Api,
	threadId: string,
	content: string,
	replyTo?: string
) =>
	(
		await write<{ comment: { id: string } }>(
			api,
			"POST",
			`/api/forum/threads/${threadId}/comments`,
			{ content, replyTo }
		)
	).comment.id;

/** The types of a player's notifications that quote `words`. */
async function told(api: Api, words: string): Promise<string[]> {
	const res = await api.get<{ items: Notice[] }>("/api/core/notifications");
	expect(res.status).toBe(200);
	return res.body.items
		.filter(({ message }) => message.includes(words))
		.map(({ type }) => type);
}

/** Answers the reply this page is about, as a player does; the new id. */
async function answerOnPage(screen: Screen, words: string): Promise<string> {
	const { page } = screen;
	const input = page.locator("#reply-input");
	await pressToOpen(
		screen,
		page
			.locator("[data-main-comment]")
			.getByRole("button", { name: REPLY_TO })
			.first(),
		input
	);
	await input.fill(words);
	const posted = page.waitForResponse(
		(got) =>
			got.request().method() === "POST" && got.url().endsWith("/comments")
	);
	await screen.press(
		page
			.locator("form")
			.filter({ has: input })
			.getByRole("button", { exact: true, name: "Post" })
	);
	const res = await posted;
	expect(res.status()).toBe(201);
	const { comment } = (await res.json()) as { comment: { id: string } };
	// It shows below at once.
	await expect(
		page.locator(
			`section[aria-labelledby="replies-title"] [id="comment-${comment.id}"]`
		)
	).toContainText(words, SLOW);
	return comment.id;
}

/** The replies a page shows, split at the one it is about. */
const shownOn = (page: Page) =>
	page.evaluate(() => {
		const ids = (rows: ArrayLike<Element>) =>
			Array.from(rows, ({ id }) => id.replace("comment-", ""));
		const all = ids(document.querySelectorAll('li[id^="comment-"]'));
		const [main] = ids(document.querySelectorAll("li[data-main-comment]"));
		const at = all.indexOf(main ?? "");
		return { above: all.slice(0, at), below: all.slice(at + 1), main };
	});

test("a reply to a reply to a reply has its own page (#224)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const run = runId();
	const title = `Cup maps ${run}`;
	const words = [
		`Start with Dustbowl, everyone knows it. (${run})`,
		`Dustbowl takes too long for a first round. (${run})`,
		`Then play one stage of it only. (${run})`,
		`One stage sounds fair to me. (${run})`,
	] as const;
	const user = await openSession(browser, "user");
	const user2 = await openSession(browser, "user2");
	const mod = await openSession(browser, "mod");

	const threadId = await newThread(user.api, title);
	const first = await newReply(user2.api, threadId, words[0]);
	const second = await newReply(mod.api, threadId, words[1], first);
	const at = (id: string) => `/forum/thread/${threadId}/reply/${id}`;

	// The third and the fourth are written on the page of the one they answer.
	const desktop = await openScreen(browser, "user", "desktop");
	await desktop.page.goto(at(second));
	const third = await answerOnPage(desktop, words[2]);
	await desktop.context.close();
	const phone = await openScreen(browser, "user2", "phone");
	await phone.page.goto(at(third));
	const fourth = await answerOnPage(phone, words[3]);
	await phone.context.close();

	await test.step("each one is stored as the answer to the one before", async () => {
		const list = await user.api.get<Replies>(
			`/api/forum/threads/${threadId}/comments`
		);
		expect(list.body.items.map(({ id }) => id)).toEqual([first]);
		expect(
			list.body.items[0]?.replies.map((r) => [r.id, r.inReplyTo, r.parentId])
		).toEqual([
			// An answer to the top reply itself says so by its parent alone.
			[second, null, first],
			[third, second, first],
			[fourth, third, first],
		]);
	});

	await test.step("the player who was answered is told", async () => {
		// The third answers the moderator. The thread is user's own, and user2
		// only wrote in it before.
		await expect
			.poll(() => told(mod.api, words[2]), SLOW)
			.toEqual(["forum.reply"]);
		await expect
			.poll(() => told(user2.api, words[2]), SLOW)
			.toEqual(["forum.comment"]);
		expect(await told(user.api, words[2])).toEqual([]);
		// The fourth answers user.
		await expect
			.poll(() => told(user.api, words[3]), SLOW)
			.toEqual(["forum.reply"]);
		expect(await told(user2.api, words[3])).toEqual([]);
	});

	const chain = [first, second, third, fourth];
	for (const width of WIDTHS) {
		await test.step(`what is above and below each reply, ${width}`, async () => {
			const screen = await openScreen(browser, "user", width);
			const { page } = screen;
			for (const [i, id] of chain.entries()) {
				await page.goto(at(id));
				await expect(page.locator("li[data-main-comment]")).toContainText(
					words[i] ?? "",
					SLOW
				);
				await expect
					.poll(() => shownOn(page))
					.toEqual({
						above: chain.slice(0, i),
						below: chain.slice(i + 1),
						main: id,
					});
			}
			// The picture: two answers above the third reply, one below it.
			await page.goto(at(third));
			const link = page.getByRole("link", { exact: true, name: title }).first();
			await expect(link).toBeVisible(SLOW);
			await expect(async () => {
				await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
				await page.waitForTimeout(600);
				await expect(link).toBeInViewport({ timeout: 500 });
				await expect(page.locator("li[data-main-comment]")).toBeInViewport({
					timeout: 500,
				});
			}).toPass(SLOW);
			await screen.shoot("forum-reply-page");
			await screen.context.close();
		});
	}
});

test("a long thread with nested replies sorts and loads more (#224)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const run = runId();
	const title = `Long thread ${run}`;
	const user = await openSession(browser, "user");
	const mod = await openSession(browser, "mod");
	const threadId = await newThread(user.api, title);
	inDatabase("fill a thread", FILL_THREAD, {
		KEY: ROLE_USERS.user2,
		LIKED: String(LIKED),
		MANY: String(MANY),
		THREAD_ID: threadId,
	});
	const list = await user.api.get<Replies>(
		`/api/forum/threads/${threadId}/comments?limit=${PAGE}`
	);
	expect(list.body.items).toHaveLength(PAGE);
	expect(list.body.total).toBe(MANY);
	const oldest = list.body.items[0]?.id;
	if (!oldest) {
		throw new Error("the long thread is empty");
	}
	// Two levels under the oldest answer: they are not counted as answers.
	const nested = await newReply(mod.api, threadId, `Nested ${run}`, oldest);
	await newReply(user.api, threadId, `Nested deeper ${run}`, nested);

	// Each width as another player: the site may remember a player's order.
	const roles: Record<Width, SessionRole> = { desktop: "user", phone: "user2" };
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const screen = await openScreen(browser, roles[width], width);
			const { page } = screen;
			const rows = page.locator('li[id^="comment-"]');
			const more = page.getByTestId("comments-load-more");
			const sortBy = async (name: string) => {
				const option = page.getByRole("option", { exact: true, name });
				await pressToOpen(
					screen,
					page.getByRole("combobox", { name: "Sort replies" }),
					option
				);
				await screen.press(option);
			};
			const loadRest = async () => {
				await expect(more).toHaveText(
					`Load more replies (${MANY - PAGE} more)`
				);
				await pressUntil(screen, more, () => expect(more).toHaveCount(0, SOON));
				// Every answer once, and the two nested ones under theirs.
				await expect(rows).toHaveCount(MANY + 2);
				const ids = await rows.evaluateAll((all) => all.map(({ id }) => id));
				expect(new Set(ids).size).toBe(MANY + 2);
			};

			await page.goto(`/forum/thread/${threadId}`);
			await expect(rows.first()).toContainText(answer(1), SLOW);
			await expect(rows.nth(1)).toContainText(`Nested ${run}`);
			await expect(rows.nth(2)).toContainText(`Nested deeper ${run}`);
			await expect(rows.nth(3)).toContainText(answer(2));
			await loadRest();
			await expect(rows.last()).toContainText(answer(MANY));

			await sortBy("Newest");
			await expect(page).toHaveURL(NEWEST, SLOW);
			await expect(rows.first()).toContainText(answer(MANY), SLOW);
			await loadRest();
			// The oldest answer is now the last one, with its nested replies.
			await expect(rows.nth(MANY - 1)).toContainText(answer(1));
			await expect(rows.last()).toContainText(`Nested deeper ${run}`);

			await sortBy("Top");
			await expect(page).toHaveURL(TOP, SLOW);
			await expect(rows.first()).toContainText(answer(LIKED), SLOW);
			await page
				.getByRole("combobox", { name: "Sort replies" })
				.evaluate((el) => el.scrollIntoView({ block: "center" }));
			await screen.shoot("forum-sorted-top");
			await screen.context.close();
		});
	}
});
