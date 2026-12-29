// Forms on a desktop and a phone, with pictures, when the answer of the server
// is lost, a button is pressed twice, two tabs are open or a field is wrong:
// votes (#5195, #5196), "Create and add" (#5201), a writer's draft (#5197), a
// feed post on its way (#5198), a map request (#5194) and a trade post (#5202).
//
// A lost answer is a request the real API did, and whose answer the page never
// gets: what the player sees next must not make the same thing a second time.
import {
	expect,
	type Locator,
	type Page,
	type Route,
	test,
} from "@playwright/test";

import { ROLE_USERS } from "../env";
import { type Api, openSession, runId } from "../flows/helpers";
import { quietNetwork, watchNetwork } from "../quiet-network";
import { inDatabase } from "../two-step/kit";
import { centre, pressAbove } from "./forum-kit";
import {
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	WIDTHS,
	type Width,
	write,
} from "./kit";

const CREATE = /^Create \(1 \/ \d+ tickets?\)$/;
const VOTE_PAGE = /\/forum\/votes\/[a-f0-9]{24}$/;
const VOTES = "/api/workshop/votes";
const COLLECTIONS = "/api/workshop/collections";
const COLLECTION_ITEM =
	/\/api\/workshop\/collections\/[a-f0-9]{24}\/items\/[a-f0-9]{24}$/;
const DRAFTS = "/api/social/blog-drafts";
const TRADE_POSTS = "/api/market/posts";
const UNKNOWN = "We could not confirm whether this went through.";

const MAKE_WRITER = `
	await db.BlogWriterModel.updateOne(
		{ userId: user._id },
		{ $setOnInsert: { steamId: user.steamId } },
		{ upsert: true }
	);
`;

// The same players write in several of these tests.
test.describe.configure({ mode: "default" });

const noAnswer = (route: Route) =>
	route.fulfill({
		json: { error: { code: "OUTCOME_UNKNOWN", message: UNKNOWN } },
		status: 503,
	});

/** The next POST to exactly this path is done, but its answer is lost. */
async function loseNextAnswer(page: Page, path: string): Promise<void> {
	let lost = false;
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			if (lost || route.request().method() !== "POST") {
				await route.fallback();
				return;
			}
			lost = true;
			const done = await route.fetch();
			expect(done.ok(), `${path}: ${done.status()}`).toBe(true);
			await noAnswer(route);
		}
	);
}

/** How many rows of a list of one's own hold these words. */
async function countMine(
	api: Api,
	path: string,
	words: string
): Promise<number> {
	const res = await api.get<{ items: unknown[] }>(path);
	expect(res.status).toBe(200);
	return res.body.items.filter((row) => JSON.stringify(row).includes(words))
		.length;
}

/** Every vote costs its author one Voting Ticket; the shop sells them. */
async function buyTicket(api: Api): Promise<void> {
	const found = await api.get<{ items: { id: string; name: string }[] }>(
		"/api/commerce/shop/items?search=Voting%20Ticket"
	);
	const ticket = found.body.items.find(({ name }) => name === "Voting Ticket");
	expect(ticket, "the shop sells Voting Tickets").toBeDefined();
	await write(api, "POST", "/api/commerce/shop/buy", { itemId: ticket?.id });
}

const ticketsOf = async (api: Api) =>
	(await api.get<{ count: number }>(`${VOTES}/tickets`)).body.count;

const shootAt = async ({ shoot }: Screen, on: Locator, name: string) => {
	await centre(on);
	await shoot(name);
};

/** One walk per width, each with its own player's screen. */
function walk(
	title: string,
	role: Parameters<typeof openScreen>[1],
	go: (screen: Screen, width: Width) => Promise<void>
) {
	for (const width of WIDTHS) {
		test(`${title} (${width})`, async ({ browser }) => {
			test.setTimeout(240_000);
			onlyLocal();
			const screen = await openScreen(browser, role, width);
			// "Leave site?", which some forms ask: yes.
			screen.page.on("dialog", (dialog) => dialog.accept());
			await go(screen, width);
			await screen.context.close();
		});
	}
}

walk(
	"a vote says what is wrong, and a lost answer never makes a second one",
	"modNew",
	async (screen) => {
		const { api, page } = screen;
		const run = runId();
		// Two: a second vote has to be possible to be able to go wrong.
		await buyTicket(api);
		await buyTicket(api);
		const before = await ticketsOf(api);

		await page.goto("/forum/votes/new");
		const title = page.locator("#vote-title");
		await title.fill(`Which mode next ${run}`, SLOW);
		await page.getByLabel("Option 1", { exact: true }).fill("Payload");
		const second = page.getByLabel("Option 2", { exact: true });
		await second.fill(" Payload ");
		await pressAbove(screen, CREATE);
		const same = page
			.locator("form")
			.getByText("Two options are the same. Change one.", { exact: true });
		await expect(same).toBeVisible(SLOW);
		await shootAt(screen, same, "5195-equal-options");
		await second.fill("Control");
		await expect(same).toHaveCount(0);

		const ends = page.locator("#vote-ends");
		const later = await ends.inputValue();
		await ends.fill("2020-01-01T10:00");
		await pressAbove(screen, CREATE);
		const past = page
			.locator("form")
			.getByText("This end date has passed. Pick a later one.");
		await expect(past).toBeVisible(SLOW);
		await shootAt(screen, past, "5195-end-in-the-past");
		await ends.fill(later);

		await loseNextAnswer(page, VOTES);
		await pressAbove(screen, CREATE);
		await expect(page.locator("form").getByText(UNKNOWN)).toBeVisible(SLOW);
		await title.fill(`Which mode next, changed ${run}`);
		await pressAbove(screen, CREATE);
		const notice = page.getByText(
			"You sent this vote before your last change",
			{ exact: true }
		);
		await expect(notice).toBeVisible(SLOW);
		await shootAt(screen, notice, "5196-sent-before");
		expect(await countMine(api, `${VOTES}/mine`, run)).toBe(1);
		expect(await ticketsOf(api)).toBe(before - 1);

		// Another one is still possible, when the player asks for it.
		await screen.press(
			page.getByRole("button", { exact: true, name: "Create another vote" })
		);
		await page.waitForURL(VOTE_PAGE, SLOW);
		expect(await countMine(api, `${VOTES}/mine`, run)).toBe(2);
		expect(await ticketsOf(api)).toBe(before - 2);
	}
);

for (const width of WIDTHS) {
	test(`a ballot with a lost answer is counted once and shows (${width})`, async ({
		browser,
	}) => {
		test.setTimeout(180_000);
		onlyLocal();
		const author = await openSession(browser, "mod");
		await buyTicket(author.api);
		const title = `Friday map ${runId()}`;
		const { id } = await write<{ id: string }>(author.api, "POST", VOTES, {
			options: ["Badwater Basin", "Gold Rush"],
			title,
		});
		const screen = await openScreen(browser, "modNew", width);
		const { api, page, press } = screen;
		await page.goto(`/forum/votes/${id}`);
		await loseNextAnswer(page, `${VOTES}/${id}/ballots`);
		const row = page.locator("label").filter({ hasText: "Gold Rush" });
		const send = page.getByRole("button", { exact: true, name: "Vote" });
		await expect(row).toBeVisible(SLOW);
		await centre(row);
		await expect(async () => {
			await press(row);
			await expect(send).toBeEnabled({ timeout: 3000 });
		}).toPass({ timeout: 30_000 });
		await press(send);
		// The page asks again, and shows the vote that was counted.
		await expect(
			page.getByRole("heading", { exact: true, name: "Cast your vote" })
		).toHaveCount(0, SLOW);
		await screen.shoot("5196-ballot-counted");
		const seen = await api.get<{ me: { responded: boolean } }>(
			`${VOTES}/${id}`
		);
		expect(seen.body.me.responded).toBe(true);
		await screen.context.close();
	});
}

walk(
	"Create and add makes one collection when adding fails first",
	"modNew",
	async (screen) => {
		const { api, page, press } = screen;
		const found = await api.get<{ items: { id: string; result: string }[] }>(
			"/api/workshop/submissions"
		);
		const open = found.body.items.find(({ result }) => result === "pending");
		expect(open, "a submission that waits for staff").toBeDefined();
		const name = `Winter maps ${runId()}`;
		let failed = false;
		await page.route(
			(url) => COLLECTION_ITEM.test(url.pathname),
			async (route) => {
				if (failed || route.request().method() !== "PUT") {
					await route.fallback();
					return;
				}
				failed = true;
				await noAnswer(route);
			}
		);

		await page.goto(`/workshop/${open?.id}`);
		const dialog = page.getByRole("dialog", { name: "Add to collection" });
		const add = page
			.locator("main")
			.getByRole("button", { exact: true, name: "Add to collection" })
			.first();
		await expect(add).toBeVisible(SLOW);
		await centre(add);
		await pressToOpen(screen, add, dialog);
		const field = dialog.getByLabel("New collection", { exact: true });
		await field.fill(name, SLOW);
		const create = dialog.getByRole("button", {
			exact: true,
			name: "Create and add",
		});
		await press(create);
		const row = dialog.locator("label").filter({ hasText: name });
		await expect(row).toHaveCount(1, SLOW);
		await expect(row.getByRole("checkbox")).not.toBeChecked();
		await expect(field).toHaveValue(name);
		await expect(create).toBeEnabled(SLOW);
		await press(create);
		await expect(row.getByRole("checkbox")).toBeChecked(SLOW);
		await expect(field).toHaveValue("");
		await expect(row).toHaveCount(1);
		await screen.shoot("5201-one-collection");
		expect(await countMine(api, `${COLLECTIONS}/mine`, name)).toBe(1);
	}
);

walk(
	"an older tab never saves over a newer blog draft",
	"mod",
	async (screen) => {
		const { api, context, page, press } = screen;
		inDatabase("make a writer", MAKE_WRITER, { KEY: ROLE_USERS.mod });
		const title = `Two medics ${runId()}`;
		const { id } = await write<{ id: string }>(api, "POST", DRAFTS, {
			content: "One plan for the last wave.",
			title,
		});
		const href = `/blog/drafts/${id}`;
		const save = (on: Page) =>
			on.getByRole("button", { exact: true, name: "Save draft" });
		await page.goto(href);
		await expect(page.locator("#title")).toHaveValue(title, SLOW);
		await quietNetwork(page, 6000);

		// The other tab saves first.
		const other = await context.newPage();
		watchNetwork(other);
		await other.goto(href);
		await expect(other.locator("#title")).toHaveValue(title, SLOW);
		await quietNetwork(other, 6000);
		await other.locator("#title").fill(`${title}, newer`);
		await centre(save(other));
		await save(other).click();
		await expect(other.getByText("Draft saved").first()).toBeVisible(SLOW);
		await other.close();

		await page.bringToFront();
		await page.locator("#title").fill(`${title}, older`);
		const answer = page.waitForResponse(
			(res) =>
				res.request().method() === "PATCH" &&
				new URL(res.url()).pathname === `${DRAFTS}/${id}`
		);
		await centre(save(page));
		await press(save(page));
		expect((await answer).status()).toBe(409);
		await screen.shoot("5197-older-tab");
		// What was typed is still on the screen, and the newer text is safe.
		await expect(page.locator("#title")).toHaveValue(`${title}, older`);
		const kept = await api.get<{ draft: { title: string } }>(`${DRAFTS}/${id}`);
		expect(kept.body.draft.title).toBe(`${title}, newer`);
	}
);

walk("a feed post on its way cannot be typed in", "modNew", async (screen) => {
	const { page, press } = screen;
	const words = `Anyone up for Mannhattan ${runId()}`;
	await page.goto("/feed/recent");
	const dialog = page.getByRole("dialog", { name: "New post" });
	const box = dialog.getByRole("textbox").first();
	await pressToOpen(
		screen,
		page.getByRole("button", { name: "Write a post" }),
		box
	);
	await press(box);
	await page.keyboard.type(words);
	const letGo = Promise.withResolvers<void>();
	await page.route(
		(url) => url.pathname === "/api/social/posts",
		async (route) => {
			if (route.request().method() === "POST") {
				await letGo.promise;
			}
			await route.fallback();
		}
	);
	const sent = page.waitForRequest(
		(req) =>
			req.method() === "POST" &&
			new URL(req.url()).pathname === "/api/social/posts"
	);
	await press(dialog.getByRole("button", { exact: true, name: "Post" }));
	// About once a week the posting rules come first.
	const agree = page.getByRole("button", { name: "Agree and post" });
	const locked = dialog.locator("[inert]").filter({ hasText: words });
	await expect(agree.or(locked).first()).toBeVisible(SLOW);
	if (await agree.isVisible()) {
		await press(agree);
	}
	await sent;
	await expect(locked).toBeVisible(SLOW);
	await page.keyboard.type(" and more");
	await expect(locked).not.toContainText("and more");
	await screen.shoot("5198-on-its-way");
	letGo.resolve();
	await expect(dialog).toBeHidden(SLOW);
});

walk("a map request says that its link is wrong", "modNew", async (screen) => {
	const { page } = screen;
	await page.goto("/maps");
	const link = page.locator("#map-link");
	await expect(link).toBeVisible(SLOW);
	await quietNetwork(page, 6000);
	await page.locator("#map-name").fill("mvm_ghost_town");
	await page.locator("#map-reason").fill("We play it every Friday.");
	await link.fill("gamebanana.com/maps/999999");
	await pressAbove(screen, "Request");
	const wrong = page.getByText("Enter a full URL (https://…).").first();
	await expect(wrong).toBeVisible(SLOW);
	await expect(link).toHaveAttribute("aria-invalid", "true");
	await shootAt(screen, link, "5194-map-link");
});

walk(
	"a trade post whose answer was lost is posted once",
	"modNew",
	async (screen) => {
		const { api, page } = screen;
		const words = `Swap for a rainy day ${runId()}`;
		await page.goto("/market/posts/new");
		const notes = page.locator('main [id$="-notes"]');
		await expect(notes).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await page.locator('main [id$="-has-gems"]').fill("1");
		await notes.fill(words);
		await loseNextAnswer(page, TRADE_POSTS);
		await pressAbove(screen, "Post");
		const unknown = page.locator("main form").getByText(UNKNOWN);
		await expect(unknown).toBeVisible(SLOW);
		await shootAt(screen, unknown, "5202-no-answer");

		// Also after a refresh, which brings back what was typed.
		await page.reload();
		await expect(notes).toHaveValue(words, SLOW);
		await quietNetwork(page, 6000);
		await pressAbove(screen, "Post");
		await expect(page).not.toHaveURL(/\/market\/posts\/new$/, SLOW);
		await expect(page.locator("main").getByText(words).first()).toBeVisible(
			SLOW
		);
		await screen.shoot("5202-one-post");
		expect(await countMine(api, `${TRADE_POSTS}/mine`, words)).toBe(1);
	}
);
