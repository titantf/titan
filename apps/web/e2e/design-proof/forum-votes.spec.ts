// The community votes as a tab of the Forum (#1923): the board, a player's own
// votes, one vote and the form, the menus that list them, and every old
// address, among them the ones the in-game votes menu opens.
import { expect, type Page, test } from "@playwright/test";

import { BASE_URL } from "../env";
import { type Api, clickUntil, runId } from "../flows/helpers";
import { DESKTOP, PHONE, shoot as shootPage } from "../new-marks/kit";
import { SLOW, write } from "../social-proof/kit";
import { enter, shoot } from "./kit";

// In order: both walks vote with the same demo player.
test.describe.configure({ mode: "default" });

const BOARD = "/forum/votes";
const VOTES = /^Votes/u;
const MENU = /^Menu and account/u;

/** A vote costs its author one Voting Ticket; the shop sells them. */
async function makeVote(api: Api, title: string): Promise<string> {
	const found = await api.get<{ items: { id: string; name: string }[] }>(
		"/api/commerce/shop/items?search=Voting%20Ticket"
	);
	const ticket = found.body.items.find(({ name }) => name === "Voting Ticket");
	expect(ticket, "the shop sells Voting Tickets").toBeDefined();
	await write(api, "POST", "/api/commerce/shop/buy", { itemId: ticket?.id });
	const { id } = await write<{ id: string }>(
		api,
		"POST",
		"/api/workshop/votes",
		{ options: ["Yes, twice a week", "No, day maps only"], title }
	);
	return id;
}

/** The forum's own menu: a column on desktop, a row of tabs on a phone. */
const votesTab = (page: Page, menu: "Forum" | "Forum feeds") =>
	page
		.getByRole("navigation", { exact: true, name: menu })
		.getByRole("link", { name: VOTES });

/** On a phone the tab has to be in the picture, on desktop it is hidden. */
const phoneTab = (page: Page) =>
	page.locator(`nav[aria-label="Forum feeds"] a[href="${BOARD}"]`);

/** Votes is the lit tab at both widths; a phone's row scrolls to it. */
async function expectTab(page: Page): Promise<void> {
	await expect(votesTab(page, "Forum")).toHaveAttribute(
		"aria-current",
		"page",
		SLOW
	);
	await page.setViewportSize(PHONE);
	await page.reload();
	await expect(votesTab(page, "Forum feeds")).toHaveAttribute(
		"aria-current",
		"page",
		SLOW
	);
	await expect(votesTab(page, "Forum feeds")).toBeInViewport();
	await page.setViewportSize(DESKTOP);
}

test("Votes is a tab of the Forum, in every menu", async ({ browser }) => {
	test.setTimeout(300_000);
	const { api, context, page } = await enter(browser, "user2");
	await context.addCookies([
		{ name: "titan-rail-open", url: BASE_URL, value: "1" },
	]);
	const run = runId();
	const title = `More night maps ${run}`;
	const id = await makeVote(api, title);
	const main = page.getByRole("main").first();

	await test.step("from the forum to the board", async () => {
		await page.goto("/forum");
		await expect(votesTab(page, "Forum")).toBeVisible(SLOW);
		await shoot(page, "1923-forum", phoneTab(page));
		await votesTab(page, "Forum").click();
		await expect(page).toHaveURL(BOARD, SLOW);
		await expect(
			main.getByRole("heading", { level: 1, name: "Voting Board" })
		).toBeVisible(SLOW);
		await expectTab(page);
		await shoot(page, "1923-board", phoneTab(page));
	});

	await test.step("the search stays on the board", async () => {
		await main.getByRole("textbox", { name: "Search votes" }).fill(run);
		await main.getByRole("button", { exact: true, name: "Search" }).click();
		await expect(page).toHaveURL(`${BOARD}?search=${run}`, SLOW);
		await expect(main.locator(`a[href="${BOARD}/${id}"]`)).toBeVisible(SLOW);
	});

	await test.step("your own votes", async () => {
		await main
			.getByRole("navigation", { exact: true, name: "Votes" })
			.getByRole("link", { exact: true, name: "Your votes" })
			.click();
		await expect(page).toHaveURL(`${BOARD}/mine`, SLOW);
		await expect(main.getByRole("link", { name: title })).toBeVisible(SLOW);
		await expectTab(page);
		await shoot(page, "1923-mine", phoneTab(page));
	});

	await test.step("one vote and the form", async () => {
		await main.getByRole("link", { name: title }).click();
		await expect(page).toHaveURL(`${BOARD}/${id}`, SLOW);
		await expect(
			page.getByRole("heading", { level: 1, name: title })
		).toBeVisible(SLOW);
		await shoot(page, "1923-vote");
		await page.goto(`${BOARD}/new`);
		await expect(
			page.getByRole("heading", { level: 1, name: "New vote" })
		).toBeVisible(SLOW);
		await shoot(page, "1923-new");
	});

	await test.step("the sidebar and the phone's menu", async () => {
		await page.goto(BOARD);
		const rail = page.locator("#site-rail");
		await expect(rail.locator(`a[href="${BOARD}"]`)).toBeVisible(SLOW);
		await expect(rail.locator(`a[href="${BOARD}/mine"]`)).toBeVisible();
		await page.setViewportSize(PHONE);
		const drawer = page.getByTestId("mobile-nav-scroll");
		await clickUntil(page.getByRole("button", { name: MENU }), drawer);
		// The phone's menu steps into a row's pages (#893).
		await drawer.getByRole("button", { name: "Community pages" }).click();
		await expect(drawer.locator(`a[href="${BOARD}"]`)).toBeVisible(SLOW);
		await expect(drawer.locator('a[href^="/votes"]')).toHaveCount(0);
		await shootPage(page, "1923-phone-menu", [PHONE], {
			at: drawer.locator(`a[href="${BOARD}"]`),
			suite: "design-proof",
		});
		await page.setViewportSize(DESKTOP);
	});

	await test.step("the Workshop keeps the votes on items", async () => {
		const answer = await page.goto("/workshop/balance");
		expect(answer?.status()).toBe(200);
		await expect(page).toHaveURL("/workshop/balance", SLOW);
	});
	await context.close();
});

test("every old vote address leads to its page in the Forum", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const { api, context, page } = await enter(browser, "user2");
	const title = `Keep the old rules ${runId()}`;
	const id = await makeVote(api, title);
	for (const [old, now] of [
		// What the in-game menu opens.
		["/votes", BOARD],
		[`/votes/${id}`, `${BOARD}/${id}`],
		["/vote", BOARD],
		["/votes/my", `${BOARD}/mine`],
		["/votes/mine", `${BOARD}/mine`],
		["/votes/new", `${BOARD}/new`],
		[`/votes/edit/${id}`, `${BOARD}/${id}`],
		[`/votes/${id}/edit`, `${BOARD}/${id}/edit`],
		["/votes?scope=mine", `${BOARD}/mine`],
		["/votes?search=rules", `${BOARD}?search=rules`],
	] as const) {
		await test.step(old, async () => {
			const answer = await page.goto(old);
			expect(answer?.status(), old).toBe(200);
			await expect(page).toHaveURL(now, SLOW);
		});
	}
	await page.goto(`/votes/${id}`);
	await expect(
		page.getByRole("heading", { level: 1, name: title })
	).toBeVisible(SLOW);
	await context.close();
});
