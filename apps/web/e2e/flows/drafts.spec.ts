// What is written in a text box of the site is still there after a reload
// (#240): Home, a guestbook, the comments of a post, a new forum thread and a
// reply in the forum. Desktop and phone.
import { randomUUID } from "node:crypto";

import {
	type Browser,
	expect,
	type Locator,
	type Page,
	test,
} from "@playwright/test";

import {
	type Api,
	clickUntil,
	me,
	openSession,
	runId,
	writePost,
} from "./helpers";

// One account has one Home box: the tests take turns.
test.describe.configure({ mode: "serial" });

const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
] as const;
const PHONE_WIDTH = 390;

interface Draft {
	box: string | null;
	id: string;
	text: string;
	thread: { tagIds: string[]; title: string } | null;
}

const listOf = async (api: Api, path: string) => {
	const res = await api.get<{ items: Draft[] }>(`/api/social/drafts${path}`);
	expect(res.status).toBe(200);
	return res.body.items;
};
const boxTexts = async (api: Api) =>
	(await listOf(api, "/boxes")).map(({ text }) => text);

/** No draft of an earlier test is in a box. */
async function emptyBoxes(api: Api) {
	const drafts = [
		...(await listOf(api, "/boxes")),
		...(await listOf(api, "?kind=thread")),
	];
	const gone = await Promise.all(
		drafts.map(({ id }) => api.send("DELETE", `/api/social/drafts/${id}`))
	);
	expect(gone.every(({ status }) => status === 200)).toBe(true);
}

async function start(browser: Browser, size: (typeof SIZES)[number]) {
	const { api, page } = await openSession(browser, "user");
	await emptyBoxes(api);
	await page.setViewportSize(size);
	return { api, page };
}

/** A box is drawn once the page knows who is signed in. */
const SIGNED_IN = { timeout: 20_000 };

// No apostrophe in the name: `.or()` cannot read a selector with one.
const homeBox = (page: Page) =>
	page.getByRole("textbox", { name: /^What.s happening/u });
const replyBox = (page: Page) =>
	page.getByRole("textbox", { name: /^(?:Reply|Add a comment|Write a comm)/u });

async function type(page: Page, box: Locator, words: string) {
	// A reply bar is folded until it is tapped.
	const pill = page.locator("[data-composer-pill]");
	await expect(box.or(pill).first()).toBeVisible(SIGNED_IN);
	if (await pill.isVisible()) {
		// A tap before the page's own code runs does nothing.
		await clickUntil(pill, box);
	}
	await box.click();
	await page.keyboard.type(words);
	await expect(box).toContainText(words);
}

/** Types, reloads at once and finds the words again, without a click. */
async function survives(page: Page, box: Locator, words: string) {
	await type(page, box, words);
	await page.reload();
	await expect(box).toBeVisible(SIGNED_IN);
	// The account's answer brings them, not the page.
	await expect(box).toContainText(words, SIGNED_IN);
}

for (const size of SIZES) {
	test(`the Home box keeps its text (${size.width})`, async ({ browser }) => {
		const { api, page } = await start(browser, size);
		const words = `Half a post ${runId()}`;
		await page.goto("/");
		await survives(page, homeBox(page), words);
		await expect.poll(() => boxTexts(api)).toContain(words);

		// On another device, which has no copy of its own.
		const other = await openSession(browser, "user");
		await other.page.goto("/");
		await expect(homeBox(other.page)).toContainText(words, SIGNED_IN);

		// Thrown away, it stays away.
		await homeBox(page).click();
		await page.keyboard.press("ControlOrMeta+a");
		await page.keyboard.press("Backspace");
		await page.reload();
		await expect(homeBox(page)).toBeVisible(SIGNED_IN);
		await expect.poll(() => boxTexts(api)).not.toContain(words);
		await expect(homeBox(page)).not.toContainText(words);
	});

	test(`the Home box keeps words written before the page is ready (${size.width})`, async ({
		browser,
	}) => {
		const { page } = await start(browser, size);
		const words = `Quicker than the page ${runId()}`;
		// The page is there and its code is still on its way (#5263).
		const code = Promise.withResolvers<void>();
		await page.route("**/_next/static/chunks/**/*.js*", async (route) => {
			await code.promise;
			await route.continue();
		});
		await page.goto("/", { waitUntil: "commit" });
		const box = homeBox(page);
		await expect(box).toBeVisible(SIGNED_IN);
		await box.click();
		await page.keyboard.type(words);
		await expect(box).toHaveValue(words);
		code.resolve();

		// The editor takes the place of the plain box, with the words and the caret.
		const editor = page.locator('[data-slot="rich-editor"][contenteditable]');
		await expect(editor).toContainText(words, SIGNED_IN);
		await expect(editor).toBeFocused();
		await page.keyboard.type(" and on");
		await expect(editor).toContainText(`${words} and on`);
	});

	test(`Home's text becomes a forum thread (${size.width})`, async ({
		browser,
	}) => {
		const { api, page } = await start(browser, size);
		const title = `A thread from Home ${runId()}`;
		const words = `Better in the forum ${runId()}`;
		await page.goto("/");
		await type(page, homeBox(page), words);
		await page.getByRole("button", { name: "Forum thread" }).click();
		const form = page.getByRole("form", { name: "New forum thread" });
		await expect(form.getByLabel("Thread title")).toBeFocused();
		await form.getByLabel("Thread title").fill(title);
		await expect(form).toContainText(words);

		// After a reload it is still a thread.
		await page.reload();
		await expect(form.getByLabel("Thread title")).toHaveValue(title, SIGNED_IN);
		await expect(form).toContainText(words);

		// The New Thread page goes on with it, and so does Home.
		await page.goto("/forum/new");
		await expect(page.getByLabel("Title")).toHaveValue(title, SIGNED_IN);
		await page.goto("/");
		await form.getByRole("button", { name: "Create thread" }).click();
		await page.waitForURL(/\/forum\/thread\/[a-f0-9]{24}/u);
		await expect.poll(() => boxTexts(api)).not.toContain(words);
		await page.goto("/");
		await expect(homeBox(page)).toBeVisible(SIGNED_IN);
		await expect(homeBox(page)).not.toContainText(words);
	});

	test(`a guestbook keeps its text (${size.width})`, async ({ browser }) => {
		const host = await me((await openSession(browser, "user2")).api);
		const { page } = await start(browser, size);
		await page.goto(`/u/${host.profile.steamId}/comments`);
		const box = page.getByRole("textbox", {
			name: `Write in ${host.user.name}'s guestbook`,
		});
		await survives(page, box, `Nice pipes ${runId()}`);
	});

	test(`the comments of a post keep their text (${size.width})`, async ({
		browser,
	}) => {
		const { api, page } = await start(browser, size);
		const post = await writePost(api, {
			content: `A post to answer ${runId()}`,
		});
		await page.goto(`/activity/${post}`);
		const words = `Half a comment ${runId()}`;
		await survives(page, replyBox(page), words);

		await expect.poll(() => boxTexts(api)).toContain(words);

		// Sent, it is a comment and no draft any more.
		await page
			.locator("[data-comment-composer]")
			.getByRole("button", { exact: true, name: "Comment" })
			.click();
		await expect(page.getByText(words)).toBeVisible();
		await expect.poll(() => boxTexts(api)).not.toContain(words);
	});

	test(`a forum reply keeps its text (${size.width})`, async ({ browser }) => {
		const { api, page } = await start(browser, size);
		const title = `A thread to answer ${runId()}`;
		// Another player's: one may open five threads in ten minutes, and the
		// other tests here open four as this one.
		const author = await openSession(browser, "user2");
		const made = await author.api.send("POST", "/api/forum/threads", {
			message: "What do you think?",
			tagIds: [],
			title,
		});
		expect(made.status).toBe(201);
		const threads = await api.get<{ items: { id: string; title: string }[] }>(
			"/api/forum/threads?feed=recent&limit=50"
		);
		const thread = threads.body.items.find((item) => item.title === title);
		await page.goto(`/forum/thread/${thread?.id}`);
		await survives(page, replyBox(page), `Half a reply ${runId()}`);
		// Another thread has a box of its own.
		await page.goto("/forum/new");
		await expect(page.getByLabel("Title")).toHaveValue("");
	});

	test(`a new thread keeps its title and tags, and waits in Drafts (${size.width})`, async ({
		browser,
	}) => {
		const { api, page } = await start(browser, size);
		const title = `Half a thread ${runId()}`;
		const words = `And its text ${runId()}`;
		const content = page.locator("#thread-content");
		const tag = page.locator("form button[aria-pressed]").first();
		await page.goto("/forum/new");
		// The button is only there once the form keeps what is typed.
		await expect(
			page.getByRole("button", { name: "Save draft" })
		).toBeVisible();
		await page.getByLabel("Title").fill(title);
		const tagged = (await tag.count()) > 0;
		if (tagged) {
			await tag.click();
			await expect(tag).toHaveAttribute("aria-pressed", "true");
		}
		await survives(page, content, words);
		await expect(page.getByLabel("Title")).toHaveValue(title);
		if (tagged) {
			await expect(tag).toHaveAttribute("aria-pressed", "true");
		}

		await page.getByRole("button", { name: "Save draft" }).click();
		await expect(page.getByLabel("Title")).toHaveValue("");
		await expect(content).not.toContainText(words);
		await page.getByRole("button", { exact: true, name: "Drafts" }).click();
		const list = page.getByRole("dialog", { name: "Drafts" });
		const row = list.getByRole("listitem").filter({ hasText: title });
		await expect(row).toBeVisible();
		if (size.width === PHONE_WIDTH) {
			// The list is a drawer at the bottom of the screen.
			const drawer = await list.boundingBox();
			expect((drawer?.y ?? 0) + (drawer?.height ?? 0)).toBeGreaterThan(820);
		}
		await row.getByRole("button").first().click();
		await expect(list).toBeHidden();
		await expect(page.getByLabel("Title")).toHaveValue(title);
		await expect(content).toContainText(words);

		// Created, it is no draft any more.
		await page.getByRole("button", { name: "Create thread" }).click();
		await page.waitForURL(/\/forum\/thread\/[a-f0-9]{24}/u);
		await expect
			.poll(async () =>
				[
					...(await listOf(api, "/boxes")),
					...(await listOf(api, "?kind=thread")),
				].map(({ thread }) => thread?.title)
			)
			.not.toContain(title);
	});
}

test("Save draft on Home puts the post in the list", async ({ browser }) => {
	const { api, page } = await start(browser, SIZES[0]);
	const words = `For later ${runId()}`;
	await page.goto("/");
	await type(page, homeBox(page), words);
	await page.getByRole("button", { name: "Save draft" }).click();
	await expect(homeBox(page)).not.toContainText(words);
	const texts = async () => (await listOf(api, "")).map(({ text }) => text);
	await expect.poll(texts).toContain(words);
	await homeBox(page).click();
	await page.getByRole("button", { exact: true, name: "Drafts" }).click();
	const row = page
		.getByRole("dialog", { name: "Drafts" })
		.getByRole("listitem")
		.filter({ hasText: words });
	await row.getByRole("button", { name: "Delete draft" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete" })
		.click();
	await expect.poll(texts).not.toContain(words);
});

// The list of drafts is taller than the question over it (#1867).
for (const size of SIZES) {
	test(`only the top drawer shows on a phone (${size.width})`, async ({
		browser,
	}) => {
		const { api, page } = await start(browser, size);
		const saved = await Promise.all(
			Array.from({ length: 8 }, (_, index) =>
				api.send("PUT", `/api/social/drafts/${randomUUID()}`, {
					cardOff: null,
					guestbookSteamId: null,
					kind: "thread",
					pictures: [],
					text: `Draft ${index} ${runId()}`,
				})
			)
		);
		expect(saved.every(({ status }) => status === 200)).toBe(true);
		await page.goto("/forum/new");
		// The button is only there once the form keeps what is typed.
		await expect(
			page.getByRole("button", { name: "Save draft" })
		).toBeVisible();
		await page.getByRole("button", { exact: true, name: "Drafts" }).click();
		// By its slot: a covered window has no role for assistive technology.
		const list = page.locator('[data-slot="dialog-content"]');
		const top = async () => Math.round((await list.boundingBox())?.y ?? -1);
		const scrolled = () => list.evaluate((el) => el.scrollTop);
		const remove = list.getByRole("button", { name: "Delete draft" }).last();
		// This also waits until the window has stopped moving.
		await remove.scrollIntoViewIfNeeded();
		const place = await top();
		await remove.click();
		const question = page.getByRole("alertdialog");
		await expect(question).toBeInViewport({ ratio: 1 });
		// On desktop both windows show, each with its own backdrop.
		await expect(page.locator(".motion-backdrop:visible")).toHaveCount(
			size.width === PHONE_WIDTH ? 1 : 2
		);
		const scroll = await scrolled();
		if (size.width === PHONE_WIDTH) {
			expect(scroll).toBeGreaterThan(0);
			await expect.poll(top).toBeGreaterThanOrEqual(size.height);
		} else {
			expect(await top()).toBe(place);
		}

		await question.getByRole("button", { name: "Cancel" }).click();
		await expect(question).toBeHidden();
		await expect.poll(top).toBe(place);
		expect(await scrolled()).toBe(scroll);
		await expect(remove).toBeFocused();
		await emptyBoxes(api);
	});
}
