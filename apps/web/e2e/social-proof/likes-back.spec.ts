// A like stays after Back (#1930) on a desktop and a phone: liked in the feed,
// the post opened, the author's profile opened, and back each time; the same
// for an unlike, and for a post and a comment on the post's own page. The page
// never reloads, and Back is judged while the feed's own read is held up, so
// what shows is what the browser kept.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { me, openSession, runId } from "../flows/helpers";
import { centre, type Look, look } from "./forum-kit";
import { onlyLocal, pressUntil, SLOW, SOON, WIDTHS, write } from "./kit";
import { FEED, newPost, POSTS_API, postCard } from "./post-kit";

test.describe.configure({ mode: "default" });

const PROFILE = /\/u\/[^/]+$/;

const heart = (row: Locator) =>
	row.getByRole("button", { exact: true, name: /^(Unlike|Like)$/ }).first();

/** The heart and the count next to it: 1 with the viewer's like, else none. */
async function expectLike(row: Locator, liked: boolean): Promise<void> {
	await expect(heart(row)).toHaveAttribute("aria-pressed", String(liked), SLOW);
	const count = row.locator("[data-like-count]").first();
	if (liked) {
		await expect(count).toHaveAttribute("title", "1 like");
		await expect(count).toBeVisible();
	} else {
		await expect(count).toBeHidden();
	}
}

/** Presses the heart, and waits until the server has it. */
async function pressLike(screen: Look, row: Locator, liked: boolean) {
	const { page } = screen;
	await expect(heart(row)).toBeVisible(SLOW);
	await centre(heart(row));
	const saved = page.waitForResponse(
		(res) =>
			res.request().method() === "PUT" &&
			new URL(res.url()).pathname.endsWith("/like")
	);
	const pressed = String(liked);
	await pressUntil(screen, heart(row), () =>
		expect(heart(row)).toHaveAttribute("aria-pressed", pressed, SOON)
	);
	expect((await saved).status()).toBe(200);
	await expectLike(row, liked);
}

/** Follows a link inside the site, without a page load. */
async function follow({ page, press }: Look, link: Locator, to: RegExp) {
	await expect(async () => {
		if (!to.test(new URL(page.url()).pathname)) {
			await centre(link);
			await press(link);
		}
		await expect(page).toHaveURL(to, { timeout: 5000 });
	}).toPass({ timeout: 45_000 });
}

/** Goes Back and runs `check` while the feed cannot be read again. */
async function back(page: Page, check: () => Promise<void>): Promise<void> {
	let release = () => {
		// Set below.
	};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	const feed = /\/api\/social\/feed/;
	await page.route(feed, async (route) => {
		await held;
		await route.continue().catch(() => undefined);
	});
	// Off the author's name: its profile card would open again over the heart.
	await page.mouse.move(1, 1);
	await page.goBack();
	await expect(page.getByText("View profile", { exact: true })).toBeHidden();
	await check();
	release();
	await page.unroute(feed);
}

/** A mark that a page load would wipe. */
const mark = (page: Page) =>
	page.evaluate(() => {
		(window as unknown as { sameLoad?: boolean }).sameLoad = true;
	});
const expectSameLoad = async (page: Page) =>
	expect(
		await page.evaluate(
			() => (window as unknown as { sameLoad?: boolean }).sameLoad
		)
	).toBe(true);

for (const width of WIDTHS) {
	test(`a like stays after Back (#1930, ${width})`, async ({ browser }) => {
		onlyLocal();
		test.setTimeout(240_000);
		const writer = await openSession(browser, "admin");
		const { steamId } = (await me(writer.api)).profile;
		const id = await newPost(writer.api, `Who is up for a round? ${runId()}`);
		const { comment } = await write<{ comment: { id: string } }>(
			writer.api,
			"POST",
			`${POSTS_API}/${id}/comments`,
			{ content: "I start in ten minutes." }
		);
		const screen = await look(browser, "user", width);
		const { page } = screen;
		const card = postCard(page, id);
		const author = card.locator(`a[href="/u/${steamId}"]`).last();
		const opened = new RegExp(`/activity/${id}$`);

		await test.step("feed: like, open the post, Back", async () => {
			await page.goto(FEED);
			await mark(page);
			await pressLike(screen, card, true);
			await screen.shoot("1930-feed-liked");
			// The card's time links to the post, once more in the wide layout.
			const time = card.locator(`a[href="/activity/${id}"]`);
			await follow(screen, time.filter({ visible: true }).first(), opened);
			await screen.shoot("1930-post-open");
			await back(page, async () => {
				await expect(page).toHaveURL(new RegExp(`${FEED}$`));
				await expectLike(card, true);
			});
		});

		await test.step("feed: another page and Back", async () => {
			await follow(screen, author, PROFILE);
			await expectLike(card, true);
			await screen.shoot("1930-profile-liked");
			await back(page, async () => {
				await expect(page).toHaveURL(new RegExp(`${FEED}$`));
				await expectLike(card, true);
				await centre(heart(card));
				await screen.shoot("1930-feed-after-back");
			});
		});

		await test.step("feed: the same for an unlike", async () => {
			await pressLike(screen, card, false);
			await follow(screen, author, PROFILE);
			await expectLike(card, false);
			await back(page, async () => {
				await expect(page).toHaveURL(new RegExp(`${FEED}$`));
				await expectLike(card, false);
			});
			await expectSameLoad(page);
		});

		await test.step("the post's page: post and comment", async () => {
			await page.goto(`/activity/${id}`);
			await mark(page);
			const reply = page.locator(`main [id="comment-${comment.id}"]`);
			await pressLike(screen, card, true);
			await pressLike(screen, reply, true);
			await follow(screen, author, PROFILE);
			await back(page, async () => {
				await expect(page).toHaveURL(opened);
				await expectLike(card, true);
				await expectLike(reply, true);
				await centre(heart(reply));
				await screen.shoot("1930-comment-after-back");
			});
			await expectSameLoad(page);
		});

		await writer.api.send("DELETE", `${POSTS_API}/${id}`);
		await Promise.all([writer.context.close(), screen.context.close()]);
	});
}
