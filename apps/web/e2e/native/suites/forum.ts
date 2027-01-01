// Writing on the forum in the app (#1236): a new thread, a comment, an answer
// to it, and a notification's link that opens the thread at the comment.
import {
	expect,
	type Locator,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import { expectIdempotent, requestDuring } from "../support/network";
import { expectClean, seen, visit, watch } from "../support/screen";

const THREADS = /\/api\/forum\/threads$/;
const COMMENTS = /\/api\/forum\/threads\/\w+\/comments$/;
const REACTIONS = /\/api\/forum\/comments\/\w+\/reactions$/;
const THREAD_URL = /\/forum\/([a-f0-9]{24})/;

const shot = async (page: Page, info: TestInfo, name: string) => {
	await page.screenshot({ path: info.outputPath(`${name}.png`) });
};

/** Writes in the box under the thread, posts it, and returns the answer. */
async function post(page: Page, text: string) {
	await page.getByRole("textbox").filter({ visible: true }).fill(text);
	const req = await requestDuring(page, "POST", COMMENTS, () =>
		page.getByRole("button", { name: "Post reply" }).click()
	);
	expectIdempotent(req, "forum reply");
	const res = await req.response();
	expect(res?.status(), await res?.text()).toBe(201);
	await expect(seen(page, text)).toBeVisible();
	const body = (await res?.json()) as { comment: { id: string } } | undefined;
	return body?.comment.id ?? "";
}

export function forumWriting() {
	test("a thread, a comment, an answer and the link to it (#1236)", async ({
		page,
	}, info) => {
		const w = watch(page);
		await visit(page, "/forum");
		await page.getByRole("button", { name: "New thread" }).click();
		const send = page.getByRole("button", { name: "Post thread" });
		await expect(send).toBeDisabled();
		await page.getByLabel("Title").fill("Payload tonight on the phone");
		await page.getByRole("checkbox").first().click();
		await page.getByLabel("Thread content").fill("Who is in for a round?");
		await shot(page, info, "new-thread");
		const req = await requestDuring(page, "POST", THREADS, () => send.click());
		expectIdempotent(req, "forum thread");
		const res = await req.response();
		expect(res?.status(), await res?.text()).toBe(201);
		await expect(page).toHaveURL(THREAD_URL);
		await expect(seen(page, "Who is in for a round?")).toBeVisible();
		const threadId = THREAD_URL.exec(page.url())?.[1];

		await post(page, "I am, at eight.");
		await page
			.getByRole("button", { name: /^Reply to / })
			.first()
			.click();
		await expect(seen(page, /^Replying to /)).toBeVisible();
		await shot(page, info, "answering");
		const answer = await post(page, "Eight works for me.");
		await expect(seen(page, /^Replying to /)).toBeHidden();
		await post(page, "Bring a medic.");
		await shot(page, info, "thread");
		// The app saves what it loaded within a second, and reads that when it
		// opens again: let the last comment be part of it.
		await expect
			.poll(() => page.evaluate(() => Object.values(localStorage).join()))
			.toContain("Bring a medic.");

		// The address a forum notification opens.
		await visit(page, `/forum/${threadId}?comment=${answer}`);
		await expect(seen(page, "Eight works for me.")).toBeVisible();
		await expect(seen(page, "Bring a medic.")).toBeHidden();
		await shot(page, info, "from-notification");
		await page.getByRole("button", { name: "Show the whole thread" }).click();
		await expect(seen(page, "Bring a medic.")).toBeVisible();
		expectClean(w.problems, "forum writing");
	});
}

/** Lets go after the hold that opens the reactions (#6345). */
async function hold(page: Page, name: RegExp, opens: Locator) {
	const box = await page.getByRole("button", { name }).last().boundingBox();
	if (!box) {
		throw new Error("the button has no place on the screen");
	}
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await expect(opens).toBeVisible();
	await page.mouse.up();
}

export function forumReactions() {
	test("hold the heart to react, and add an emoji to a reply (#6345, #6344)", async ({
		page,
	}, info) => {
		const w = watch(page);
		await visit(page, "/forum/new");
		await page.getByLabel("Title").fill("Reactions on the phone");
		await page.getByRole("checkbox").first().click();
		await page.getByLabel("Thread content").fill("Hold the heart below.");
		await shot(page, info, "reactions-switch");
		await page.getByRole("button", { name: "Post thread" }).click();
		await expect(page).toHaveURL(THREAD_URL);

		// The emoji goes where the cursor is.
		const box = page.getByRole("textbox").filter({ visible: true });
		await box.click();
		await page.keyboard.type("Good game all");
		for (const _ of "all") {
			await page.keyboard.press("ArrowLeft");
		}
		await page.getByRole("button", { name: "Add an emoji" }).click();
		await page.getByLabel("Search emotes and emoji").fill("party popper");
		await shot(page, info, "emoji-picker");
		await page
			.getByRole("button", { exact: true, name: "party popper" })
			.click();
		await expect(box).toHaveValue("Good game \u{1F389}all");
		await requestDuring(page, "POST", COMMENTS, () =>
			page.getByRole("button", { name: "Post reply" }).click()
		);
		await expect(seen(page, "Good game \u{1F389}all")).toBeVisible();

		// Letting go after the hold does not like as well.
		const like = page.getByRole("button", { name: /^Like/ });
		const fire = page.getByRole("button", { exact: true, name: "Fire" });
		await page
			.getByRole("button", { name: /^React to / })
			.last()
			.click();
		await expect(fire).toBeVisible();
		await page
			.getByRole("button", { exact: true, name: "Close" })
			.click({ position: { x: 20, y: 600 } });
		await expect(fire).toBeHidden();
		expectClean(w.problems, "the button for reactions");
		await hold(page, /^Like/, fire);
		await expect(fire).toBeVisible();
		await shot(page, info, "reaction-tray");
		await requestDuring(page, "PUT", REACTIONS, () => fire.click());
		await expect(fire).toBeHidden();
		await expect(
			page.getByRole("button", { name: /^1 reaction: / })
		).toBeVisible();
		await expect(like.last()).toBeVisible();
		await shot(page, info, "reacted");
		await like.last().click();
		await expect(
			page.getByRole("button", { name: /^Unlike, 1 like/ })
		).toBeVisible();
		expectClean(w.problems, "forum reactions");
	});
}

/** Signed out: the thread asks to sign in where the box would be. */
export function forumSignedOut() {
	test("a thread offers to sign in to reply (#1236)", async ({ page }) => {
		await visit(page, "/forum");
		await seen(page, /What do you think/).click();
		await expect(page).toHaveURL(THREAD_URL);
		await expect(
			page.getByRole("button", { name: "Sign in to reply" })
		).toBeVisible();
	});
}
