// Reposts and quote posts (#789) on a desktop and a phone: repost, undo and
// quote on the home, guild and profile feeds, what the author is told and
// counts, a post whose author limits who may share it, and a removed original.
import { expect, type Page, test } from "@playwright/test";

import { type Api, me, openSession, runId } from "../flows/helpers";
import { centre, type Look, look, refusal } from "./forum-kit";
import { onlyLocal, pressToOpen, SLOW, WIDTHS, write } from "./kit";
import {
	FEED,
	newPost,
	POSTS_API,
	postCard,
	refusedPost,
	sendPost,
} from "./post-kit";

// One after the other: they share players, and a player writes five posts a
// minute at most.
test.describe.configure({ mode: "default" });

/** Two owners of a guild, so both have the Guild feed; the author has none. */
const SHARERS = { desktop: "user", phone: "user2" } as const;
const OTHER_SHARERS = { desktop: "user2", phone: "user" } as const;
const GUILD_FEED = "/feed/guild";
const SHARE = /^Repost(ed)?(,|$)/;
const LIMITED = "The author limits who can repost and quote this";

interface Notice {
	href: string | null;
	message: string;
	type: string;
}
interface Shared {
	post: {
		quote?: { post: { id: string } | null };
		quoteCount: number;
		repostCount: number;
		reposted: boolean;
	};
}

const repostPath = (id: string) => `${POSTS_API}/${id}/repost`;
const profile = (steamId: string) => `/u/${steamId}`;

const sharedPost = async (api: Api, id: string) => {
	const res = await api.get<Shared>(`${POSTS_API}/${id}`);
	expect(res.status).toBe(200);
	return res.body.post;
};

/** "<name> reposted", right over the post it is about. */
const repostLine = (page: Page, id: string) =>
	page.locator(`main [data-repost-line]:has(+ #post-${id})`);

const shareButton = (page: Page, id: string) =>
	postCard(page, id).getByRole("button", { name: SHARE });

/** The button's name while the viewer is the only one who shares the post. */
const shareName = (reposted: boolean, quotes: number) =>
	[
		...(reposted ? ["Reposted", "1 repost"] : ["Repost"]),
		...(quotes > 0 ? [`${quotes} ${quotes === 1 ? "quote" : "quotes"}`] : []),
	].join(", ");

type Row = "Quote" | "Repost" | "Undo repost";

/** A row of the repost menu: a popup on desktop, a sheet on a phone. */
const shareRow = ({ page, width }: Look, name: Row) =>
	width === "phone"
		? page
				.getByRole("dialog", { exact: true, name: "Repost" })
				.getByRole("button", { exact: true, name })
		: page.getByRole("menuitem", { exact: true, name });

async function openShare(screen: Look, id: string, name: Row): Promise<void> {
	const button = shareButton(screen.page, id);
	await expect(button).toBeVisible(SLOW);
	await centre(button);
	await pressToOpen(screen, button, shareRow(screen, name));
}

/** Presses Repost or Undo repost on the post's card, and waits for the server. */
async function setRepost(
	screen: Look,
	id: string,
	name: "Repost" | "Undo repost"
): Promise<void> {
	const { page } = screen;
	await openShare(screen, id, name);
	const saved = page.waitForResponse(
		(res) =>
			res.request().method() === "PUT" &&
			new URL(res.url()).pathname === repostPath(id)
	);
	await screen.press(shareRow(screen, name));
	expect((await saved).status()).toBe(200);
}

/** Quotes the post from its card; the id of the quote. */
async function quote(
	screen: Look,
	{ id, writer }: { id: string; writer: string },
	words: string
): Promise<string> {
	const { page } = screen;
	await openShare(screen, id, "Quote");
	await screen.press(shareRow(screen, "Quote"));
	const dialog = page.getByRole("dialog", { name: "Quote post" });
	const box = dialog.getByRole("textbox").first();
	await expect(box).toBeVisible(SLOW);
	await expect(dialog).toContainText(`You are quoting a post by ${writer}.`);
	await screen.press(box);
	await page.keyboard.type(words);
	await screen.shoot("789-quote-dialog");
	return await sendPost(screen, dialog);
}

/** The quote's small card shows the original and is one link to it. */
async function expectQuoteCard(
	page: Page,
	quoteId: string,
	original: { id: string; words: string; writer: string }
) {
	const card = postCard(page, quoteId).locator("[data-quoted-post]");
	await expect(card).toContainText(original.words, SLOW);
	const link = card.getByRole("link", {
		name: `Quoted post by ${original.writer}`,
	});
	await expect(link).toHaveAttribute("href", `/activity/${original.id}`);
	return link;
}

/** What the author was told about these reposts and quotes, by address. */
async function told(api: Api, ids: string[]): Promise<string[]> {
	const res = await api.get<{ items: Notice[] }>(
		"/api/core/notifications?limit=50"
	);
	expect(res.status).toBe(200);
	const pages = new Set(ids.map((id) => `/activity/${id}`));
	return res.body.items
		.filter(
			({ href, type }) =>
				(type === "social.repost" || type === "social.quote") &&
				pages.has(href ?? "")
		)
		.map(({ href, message }) => `${message} ${href}`)
		.sort();
}

/** The author's own pages: the notifications and the post's insights. */
async function expectAuthorSees(
	screen: Look,
	id: string,
	quotes: string[]
): Promise<void> {
	const { api, page } = screen;
	const insights = await api.get<{ quotes: number; reposts: number }>(
		`${POSTS_API}/${id}/insights`
	);
	expect(insights.status).toBe(200);
	expect(insights.body).toMatchObject({ quotes: quotes.length, reposts: 1 });

	await page.goto(`/activity/${id}/insights`);
	for (const [name, count] of [
		["Reposts", "1"],
		["Quotes", String(quotes.length)],
	] as const) {
		const tile = page
			.locator("main dl > div")
			.filter({ has: page.getByText(name, { exact: true }) });
		await expect(tile.locator("dd")).toHaveText(count, SLOW);
	}
	await screen.shoot("789-insights");

	await page.goto("/notifications");
	for (const opens of [id, ...quotes]) {
		await expect(
			page.locator(`main a[href="/activity/${opens}"]`).first()
		).toBeVisible(SLOW);
	}
	await expect(page.locator("main")).toContainText("reposted your post");
	await expect(page.locator("main")).toContainText("quoted your post");
	await screen.shoot("789-notifications");
}

async function shareEverywhere(screen: Look, author: Look): Promise<void> {
	const { api, page, width } = screen;
	const run = runId();
	const sharer = await me(api);
	const writer = (await me(author.api)).user.name;
	const words = `Two Cities at nine, all welcome, ${width} ${run}`;
	const id = await newPost(author.api, words);
	const original = { id, words, writer };
	const line = repostLine(page, id);
	const button = shareButton(page, id);
	const inGuildFeed = async (who: Api) => {
		const res = await who.get<{ items: { id: string }[] }>(
			"/api/social/feed?scope=guild"
		);
		expect(res.status).toBe(200);
		return res.body.items.some((post) => post.id === id);
	};

	// The first press is on the plain post, new on the home feed.
	await page.goto(FEED);
	await expect(button).toHaveAccessibleName(shareName(false, 0), SLOW);
	await expect(line).toHaveCount(0);
	expect(await inGuildFeed(api)).toBe(false);
	await setRepost(screen, id, "Repost");
	await expect(button).toHaveAccessibleName(shareName(true, 0));

	const quotes: string[] = [];
	for (const [place, path] of [
		["home", FEED],
		["guild", GUILD_FEED],
		["profile", profile(sharer.profile.steamId)],
	] as const) {
		await test.step(`the ${place} feed`, async () => {
			await page.goto(path);
			await expect(line).toHaveText("You reposted", SLOW);
			await expect(postCard(page, id)).toHaveCount(1);
			await centre(line);
			await screen.shoot(`789-${place}`);

			const quoteId = await quote(screen, original, `See ${place} ${run}`);
			quotes.push(quoteId);
			const count = quotes.length;
			await expect(button).toHaveAccessibleName(shareName(true, count), SLOW);
			// The guild's feed has what its members repost, not all they write.
			if (place !== "guild") {
				await expectQuoteCard(page, quoteId, original);
			}

			await setRepost(screen, id, "Undo repost");
			if (place !== "home") {
				// These feeds had it as a repost only: it leaves them when they load
				// again, which can be at any moment. The home feed keeps it.
				await page.goto(FEED);
			}
			await expect(button).toHaveAccessibleName(shareName(false, count), SLOW);
			await expect(line).toHaveCount(0);
			expect(await sharedPost(api, id)).toMatchObject({
				quoteCount: count,
				repostCount: 0,
				reposted: false,
			});

			await setRepost(screen, id, "Repost");
			await expect(button).toHaveAccessibleName(shareName(true, count));
			await page.goto(path);
			await expect(line).toHaveText("You reposted", SLOW);
			await expect(button).toHaveAccessibleName(shareName(true, count));
		});
	}

	await test.step("the author is told and counts it", async () => {
		const { name } = sharer.user;
		// Four times reposted, one notice.
		const notices = [
			`${name} reposted your post. /activity/${id}`,
			...quotes.map((it) => `${name} quoted your post. /activity/${it}`),
		].sort();
		await expect.poll(() => told(author.api, [id, ...quotes])).toEqual(notices);
		await expectAuthorSees(author, id, quotes);
	});

	await test.step("undone, it is in none of the feeds", async () => {
		await setRepost(screen, id, "Undo repost");
		await expect(line).toHaveCount(0);
		await page.reload();
		const last = quotes.at(-1) ?? "";
		const link = await expectQuoteCard(page, last, original);
		await expect(postCard(page, id)).toHaveCount(0);
		expect(await inGuildFeed(api)).toBe(false);
		await centre(link);
		await screen.shoot("789-quote-card");
		// The quotes stay, and their card opens the original.
		await screen.press(link);
		await page.waitForURL(`**/activity/${id}`);
		await expect(
			page.locator(`#post-${id}`).filter({ visible: true }).first()
		).toContainText(words, SLOW);

		await page.goto(FEED);
		await expect(page.locator('main [id^="post-"]').first()).toBeVisible(SLOW);
		await expect(line).toHaveCount(0);
	});
}

test("repost, undo and quote on the home, guild and profile feeds (#789)", async ({
	browser,
}) => {
	test.setTimeout(600_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const author = await look(browser, "admin", width);
			const screen = await look(browser, SHARERS[width], width);
			await shareEverywhere(screen, author);
			await screen.context.close();
			await author.context.close();
		});
	}
});

test("a post whose author limits it is not reposted or quoted (#789)", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	onlyLocal();
	const author = await openSession(browser, "mod");
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const { post } = await write<{ post: { id: string } }>(
				author.api,
				"POST",
				POSTS_API,
				{
					content: `Only for whom I name, ${width} ${run}`,
					replyAudience: "mentioned",
				}
			);
			const screen = await look(browser, OTHER_SHARERS[width], width);
			const { api, page } = screen;
			await page.goto(FEED);
			await openShare(screen, post.id, "Repost");
			await expect(page.getByText(LIMITED, { exact: true })).toBeVisible();
			await expect(shareRow(screen, "Repost")).toBeDisabled();
			await expect(shareRow(screen, "Quote")).toBeDisabled();
			await screen.shoot("789-limited");

			// The same two without the menu.
			expect(
				await refusal(api, "PUT", repostPath(post.id), { reposted: true })
			).toBe("403 SHARE_LIMITED");
			expect(
				await refusedPost(api, POSTS_API, {
					content: `Look at this ${run}`,
					quotedPostId: post.id,
				})
			).toBe("403 SHARE_LIMITED");
			expect(await sharedPost(api, post.id)).toMatchObject({
				quoteCount: 0,
				repostCount: 0,
				reposted: false,
			});
			await screen.context.close();
		});
	}
});

test("a removed original is gone from reposts and quotes (#789)", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	onlyLocal();
	const author = await openSession(browser, "mod");
	const writer = (await me(author.api)).user.name;
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const words = `Wrong server address, ${width} ${run}`;
			const id = await newPost(author.api, words);
			const screen = await look(browser, "modNew", width);
			const { api, page } = screen;
			await write(api, "PUT", repostPath(id), { reposted: true });
			const { post } = await write<{ post: { id: string } }>(
				api,
				"POST",
				POSTS_API,
				{ content: `Join here ${run}`, quotedPostId: id }
			);
			await page.goto(FEED);
			await expect(repostLine(page, id)).toHaveText("You reposted", SLOW);
			await expectQuoteCard(page, post.id, { id, words, writer });

			const removed = await author.api.send("DELETE", `${POSTS_API}/${id}`);
			expect(removed.status).toBe(200);
			const { steamId } = (await me(api)).profile;
			for (const path of [profile(steamId), FEED]) {
				await page.goto(path);
				const card = postCard(page, post.id).locator("[data-quoted-post]");
				await expect(card).toHaveText("This post is not available.", SLOW);
				await expect(card.getByRole("link")).toHaveCount(0);
				await expect(postCard(page, id)).toHaveCount(0);
				await expect(page.locator("main")).not.toContainText(words);
			}
			await centre(postCard(page, post.id));
			await screen.shoot("789-removed-original");

			// Nor does the server send it, or take another repost of it.
			expect((await sharedPost(api, post.id)).quote).toEqual({ post: null });
			await write(api, "PUT", repostPath(id), { reposted: false });
			expect(
				await refusal(api, "PUT", repostPath(id), { reposted: true })
			).toBe("404 NOT_FOUND");
			await screen.context.close();
		});
	}
});
