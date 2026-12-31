// A send that is refused or slow, on a desktop and a phone, with pictures: the
// question about a buyer goes when the buyer is gone (#5390), a refused vote
// and a refused invite link show what is there now (#5392, #5391), and a box
// takes no words while its text is on the way (#5393).
import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

import { copiesOf, grant } from "../design-proof/late-answers-kit";
import { ROLE_USERS } from "../env";
import { runId } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { inDatabase } from "../two-step/kit";
import { pressAbove, threadPath } from "./forum-kit";
import { pressToOpen, SLOW, write } from "./kit";
import { shootAt, walk } from "./lost-answer";
import { otherPlayer } from "./other-player";

const PLAYER = ROLE_USERS.user;
/** The guild the demo's `user` leads (seed-demo/sections/guilds.ts). */
const GUILD = "OWL";
const LINKS = `/api/guilds/${GUILD}/links`;
const MAX_LINKS = 10;
/** No open invite links in GUILD. */
const CLEAR_LINKS = `
	const guild = await db.GuildModel.findOne({ tag: process.env.GUILD });
	await db.GuildInviteLinkModel.deleteMany({ guildId: guild._id });
`;
/** MANY open invite links in GUILD, as KEY's player would make them. */
const MAKE_LINKS = `
	const guild = await db.GuildModel.findOne({ tag: process.env.GUILD });
	await db.GuildInviteLinkModel.insertMany(
		Array.from({ length: Number(process.env.MANY) }, (_, i) => ({
			byId: user._id,
			code: "Walk" + Date.now().toString(36).slice(-5) + "ABCDEFGHJK"[i],
			expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
			guildId: guild._id,
			maxUses: 10,
			uses: 0,
		}))
	);
`;
const TICKETS = "/api/support/tickets";
const SELL_NOW = /^Sell now for/;
const REPLY_BOX = /Leave a reply/;
const TRAILS = [
	"Devil Smiley Trail",
	"Wonder Trail",
	"Kaleidoscope Trail",
	"Forever Alone Trail",
	"Skull Charm",
	"Lost Soul",
	"Kirby Trail",
	"Okami Trail",
];

// Both widths share one player and one guild.
test.describe.configure({ mode: "default" });

/** Holds the next POST to this path until the returned call lets it go. */
async function holdNextPost(page: Page, path: string): Promise<() => void> {
	const letGo = Promise.withResolvers<void>();
	let held = false;
	await page.route(
		(url) => url.pathname === path,
		async (route) => {
			if (!held && route.request().method() === "POST") {
				held = true;
				await letGo.promise;
			}
			await route.fallback();
		}
	);
	return letGo.resolve;
}

const postTo = (page: Page, path: string) =>
	page.waitForRequest(
		(req) => req.method() === "POST" && new URL(req.url()).pathname === path
	);

walk(
	"the question about a buyer goes when the buyer is gone",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		const [item] = grant("user", TRAILS);
		if (!item) {
			throw new Error("an item is needed");
		}
		const buyer = await otherPlayer(screen, "user2");
		const order = await buyer.api.send<{ id: string }>(
			"POST",
			"/api/market/orders",
			{
				allowAboveListing: true,
				itemId: item.itemId,
				price: 2,
				quantity: 1,
			},
			{ idempotencyKey: randomUUID() }
		);
		expect(order.status, JSON.stringify(order.body)).toBe(201);

		await page.goto(`/market?sell=${item.id}`);
		const dialog = page
			.getByRole("dialog")
			.filter({ hasText: "Sell on the Market" });
		await expect(dialog.getByText("to a waiting buyer").first()).toBeVisible(
			SLOW
		);
		const waiting = dialog.getByText("A buyer is waiting at");
		await dialog.locator("#listing-price").fill("1.50");
		await press(dialog.locator("form button[type=submit]"));
		await expect(waiting).toBeVisible(SLOW);
		await shootAt(screen, waiting, "5390-buyer-waits");

		const cancelled = await buyer.api.send(
			"POST",
			`/api/market/orders/${order.body.id}/cancel`,
			{},
			{ idempotencyKey: randomUUID() }
		);
		expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
		const refused = page.waitForResponse(
			(res) => new URL(res.url()).pathname === "/api/market/orders/sell"
		);
		await press(
			dialog
				.getByRole("status")
				.filter({ hasText: "A buyer is waiting at" })
				.getByRole("button", { name: SELL_NOW })
		);
		expect((await refused).status()).toBe(409);
		await expect(waiting).toHaveCount(0, SLOW);
		await expect(dialog.locator("#listing-price")).toHaveValue("1.50");
		const list = dialog.locator("form button[type=submit]");
		await expect(list).toBeEnabled(SLOW);
		await shootAt(screen, list, "5390-buyer-gone");
		expect(await copiesOf(api, item.itemId)).toBe(1);
	}
);

walk("a refused vote shows the poll as it is now", "user", async (screen) => {
	const { api, page, press } = screen;
	const mod = await otherPlayer(screen, "mod");
	const question = `Which map on Friday ${runId()}`;
	const { id } = await write<{ id: string }>(
		mod.api,
		"POST",
		"/api/forum/threads",
		{
			message: "Pick one for the evening.",
			poll: {
				length: 3600,
				options: ["Badwater Basin", "Gold Rush"],
				question,
			},
			title: `Friday evening ${runId()}`,
		}
	);
	await page.goto(threadPath(id));
	const card = page.locator("section").filter({ hasText: question }).last();
	const choice = card.getByRole("radio", { name: "Gold Rush" });
	await expect(choice).toBeVisible(SLOW);
	await quietNetwork(page, 6000);
	await choice.check();
	// The same player votes in another tab.
	const thread = await api.get<{
		poll: { options: { id: string; name: string }[] };
	}>(`/api/forum/threads/${id}`);
	const other = thread.body.poll.options.find(
		({ name }) => name === "Badwater Basin"
	);
	const path = `/api/forum/threads/${id}/poll/vote`;
	await write(api, "POST", path, { optionId: other?.id });

	const refused = page.waitForResponse(
		(res) => new URL(res.url()).pathname === path
	);
	await press(card.getByRole("button", { exact: true, name: "Vote" }));
	expect((await refused).status()).toBe(409);
	await expect(card.getByRole("radio")).toHaveCount(0, SLOW);
	await expect(card.getByLabel("Your vote")).toBeVisible(SLOW);
	await shootAt(screen, card, "5392-vote-refused");
});

walk(
	"a refused invite link shows the links there are",
	"user",
	async (screen) => {
		const { page, press } = screen;
		inDatabase("no invite links", CLEAR_LINKS, { GUILD, KEY: PLAYER });
		await page.goto(`/guilds/${GUILD}/manage`);
		await quietNetwork(page, 6000);
		const dialog = page
			.getByRole("dialog")
			.filter({ hasText: "Invite players to" });
		await pressToOpen(
			screen,
			page.getByRole("button", { exact: true, name: "Invite" }).first(),
			dialog
		);
		await press(dialog.getByRole("tab", { name: "Invite links" }));
		const make = dialog.getByRole("button", { name: "Make a link" });
		await expect(make).toBeEnabled(SLOW);
		// Another officer makes the last ones meanwhile.
		inDatabase("ten invite links", MAKE_LINKS, {
			GUILD,
			KEY: PLAYER,
			MANY: String(MAX_LINKS),
		});
		const refused = page.waitForResponse(
			(res) =>
				res.request().method() === "POST" &&
				new URL(res.url()).pathname === LINKS
		);
		await press(make);
		expect((await refused).status()).toBe(409);
		await expect(dialog.getByText("the most a guild can have")).toBeVisible(
			SLOW
		);
		await expect(dialog.getByRole("button", { name: "Copy" })).toHaveCount(
			MAX_LINKS
		);
		await expect(make).toBeDisabled();
		await shootAt(screen, make, "5391-links-shown");
		inDatabase("no invite links", CLEAR_LINKS, { GUILD, KEY: PLAYER });
	}
);

walk("a box takes no words while it is sent", "user", async (screen) => {
	const { api, page } = screen;
	const { number } = await write<{ number: number }>(api, "POST", TICKETS, {
		category: "Website Bug",
		message: "It is blank after I buy.",
		subject: `Blank shop page ${runId()}`,
	});
	const path = `${TICKETS}/${number}/replies`;
	const words = `It works again ${runId()}`;
	await page.goto(`/tickets/${number}`);
	const box = page.getByRole("textbox", { name: REPLY_BOX });
	await expect(box).toBeVisible(SLOW);
	await quietNetwork(page, 6000);
	await box.fill(words);
	const letReplyGo = await holdNextPost(page, path);
	const replySent = postTo(page, path);
	await pressAbove(screen, "Post reply");
	await replySent;
	const held = page.locator("[inert]").filter({ has: page.getByText(words) });
	await expect(held.first()).toBeVisible(SLOW);
	await page.keyboard.type("lost words");
	await expect(held.first()).not.toContainText("lost words");
	await shootAt(screen, held.first(), "5393-reply-on-its-way");
	letReplyGo();
	await expect(box).toHaveText("", SLOW);
	await expect(page.locator("main").getByText(words).first()).toBeVisible(SLOW);
	await box.fill("The next words");
	await expect(box).toHaveText("The next words");
	await box.fill("");
});
