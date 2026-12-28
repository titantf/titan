// Trade ratings, reports and trade bans from both sides (#1695): two demo
// players and a moderator walk through all of it once, with a picture of each
// page on a desktop and on a phone. A demo player ends with a declined trade
// ban, so it runs alone and is no part of a full run.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { ROLE_USERS, SCREENSHOT_DIR } from "../env";
import { forceTheme } from "../fixtures";
import { openSession, type Session } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { loadSeedIds } from "../routes";
import { inDatabase } from "../two-step/kit";

const SHOTS = join(SCREENSHOT_DIR, "trade-trust");
const SIZES = {
	desktop: { height: 900, width: 1440 },
	phone: { height: 844, width: 390 },
} as const;
const COMMENT = "Items were as shown. Slow to answer.";
const RATING_REPORT = "I answered within a minute. This comment is not true.";
const TRADE_REPORT = "They asked me to send the rest outside of the trade.";
const BAN_REASON = "Asked players to trade outside of Titan.";
const APPEAL =
	"I did not know the rule. I have read it now and will follow it.";
const ANSWER = "Thanks for reading the rules. The ban ends on its date.";

/** An open withdrawal of KEY's, as the staff queue would show one. */
const OPEN_WITHDRAWAL = `
	await db.ExchangeOrderModel.create({
		amount: 9,
		gemsSpent: 0,
		status: "pending",
		steamId: user.steamId,
		type: "Withdraw Gems",
		userId: user._id,
	});
`;

interface People {
	mod: Session;
	owner: Session;
	partner: Session;
	player: Session;
}
let people: People;
let playerId = "";
let playerSteamId = "";
let partnerSteamId = "";

const personOf = (key: string) => {
	const person = loadSeedIds().people.find((p) => p.key === key);
	if (!person) {
		throw new Error(`no demo player ${key}`);
	}
	return person;
};

/** The page as it is now, on a desktop and on a phone. */
async function shoot(page: Page, name: string, text?: string) {
	for (const [size, viewport] of Object.entries(SIZES)) {
		await page.setViewportSize(viewport);
		if (text) {
			await page
				.getByText(text)
				.filter({ visible: true })
				.first()
				.scrollIntoViewIfNeeded();
		}
		await page.waitForTimeout(600);
		await page.screenshot({
			animations: "disabled",
			path: join(SHOTS, `${name}-${size}.png`),
		});
	}
	await page.setViewportSize(SIZES.desktop);
}

/** Fills the open report dialog and gives the number of the staff ticket. */
async function report(page: Page, reason: string): Promise<number> {
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Reason").fill(reason);
	const sent = page.waitForResponse((r) =>
		r.url().endsWith("/api/support/reports")
	);
	await dialog.getByRole("button", { name: "Submit report" }).click();
	const response = await sent;
	expect(response.status()).toBe(201);
	await expect(dialog).toBeHidden();
	return ((await response.json()) as { number: number }).number;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
	test.setTimeout(120_000);
	mkdirSync(SHOTS, { recursive: true });
	const player = personOf(ROLE_USERS.user);
	playerId = player.id;
	playerSteamId = player.steamId;
	partnerSteamId = personOf(ROLE_USERS.user2).steamId;
	const open = async (role: "admin" | "mod" | "user" | "user2") => {
		const session = await openSession(browser, role);
		await forceTheme(session.page, "dark");
		await session.page.setViewportSize(SIZES.desktop);
		return session;
	};
	people = {
		mod: await open("mod"),
		owner: await open("admin"),
		partner: await open("user2"),
		player: await open("user"),
	};
	// A finished trade between the two, for both to rate and report.
	const url = await people.partner.api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	const sent = await people.player.api.send<{ id: string }>(
		"POST",
		"/api/market/trades",
		{ ...url.body, message: "As we agreed in chat.", myCredits: 0.25 }
	);
	expect(sent.status).toBe(201);
	const accepted = await people.partner.api.send(
		"POST",
		`/api/market/trades/${sent.body.id}/accept`
	);
	expect(accepted.status).toBe(200);
});

test.afterAll(() =>
	Promise.all(Object.values(people).map((s) => s.context.close()))
);

let ratingTicket = 0;
let tradeTicket = 0;

test("a player rates a finished trade and reports it", async () => {
	const { page } = people.partner;
	await page.goto("/trading/history");
	const rate = page.getByRole("button", { name: "Rate this trade" }).first();
	await expect(rate).toBeVisible();
	await shoot(page, "01-player-finished-trade", "Rate this trade");
	await rate.click();
	const dialog = page.getByRole("dialog");
	await dialog.getByRole("radio", { name: "Negative" }).click();
	await dialog.getByLabel("Comment (optional)").fill(COMMENT);
	await shoot(page, "02-player-rates-the-trade");
	await dialog.getByRole("button", { name: "Send rating" }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText(COMMENT).first()).toBeVisible();

	await page.getByRole("button", { name: "Report trade" }).first().click();
	await expect(dialog).toContainText("Report this trade");
	await shoot(page, "03-player-reports-the-trade");
	tradeTicket = await report(page, TRADE_REPORT);
});

test("the score and the rating show, and the rated player reports it", async () => {
	const { page } = people.player;
	await page.goto(`/u/${playerSteamId}/trades`);
	await expect(page.getByText(COMMENT)).toBeVisible();
	await shoot(page, "04-player-profile-ratings", COMMENT);
	await page.getByRole("button", { name: "Report rating" }).first().click();
	await expect(page.getByRole("dialog")).toContainText("Report this rating");
	ratingTicket = await report(page, RATING_REPORT);
});

test("the score shows on the Outpost and in the trade window", async () => {
	const { api } = people.player;
	const { page } = people.partner;
	const url = await api.get<{ partner: string; secret: string }>(
		"/api/market/trades/url"
	);
	const query = new URLSearchParams(url.body);
	await page.goto(`/trading/new?${query}`);
	await expect(page.getByText(/^Trade score/).first()).toBeAttached();
	await shoot(page, "05-player-trade-window");
	// A small demo has no trade posts, so the rated player makes one.
	const post = await api.send("POST", "/api/market/posts", {
		hasCredits: 0.5,
		notes: "Open to offers.",
		wants: [{ kind: "offers" }],
	});
	expect(post.status).toBe(201);
	await page.goto("/outpost?kind=titan");
	await expect(page.getByText(/^Trade score/).first()).toBeAttached();
	await shoot(page, "06-player-outpost");
});

test("staff read the reports with the trade in them", async () => {
	const { page } = people.mod;
	await page.goto(`/admin/support/tickets/${tradeTicket}`);
	await expect(page.getByText(TRADE_REPORT).first()).toBeVisible();
	await shoot(page, "07-staff-trade-report");
	await page.goto(`/admin/support/tickets/${ratingTicket}`);
	await expect(page.getByText(RATING_REPORT).first()).toBeVisible();
	await shoot(page, "08-staff-rating-report");
});

test("staff remove a rating with a reason", async () => {
	const { page } = people.mod;
	await page.goto(`/u/${playerSteamId}/trades`);
	const row = page.getByRole("listitem").filter({ hasText: COMMENT });
	await row.getByRole("button", { name: "Remove", exact: true }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Reason").fill("The comment is not true.");
	await shoot(page, "09-staff-remove-rating");
	await dialog.getByRole("button", { name: "Remove rating" }).click();
	await expect(row).toHaveCount(0);
});

test("staff give a trade ban with a reason and a length", async () => {
	const { page } = people.mod;
	await page.goto(`/admin/users/${playerId}/moderation`);
	await page.getByRole("button", { name: "Give a trade ban" }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Reason").fill(BAN_REASON);
	await shoot(page, "10-staff-give-trade-ban");
	await dialog.getByRole("button", { name: "Give trade ban" }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText(BAN_REASON).first()).toBeVisible();
	await shoot(page, "11-staff-player-with-trade-ban", BAN_REASON);
});

test("the player reads why and until when, and appeals once", async () => {
	const { api, page } = people.player;
	await page.goto("/trade-ban");
	await expect(page.getByText(BAN_REASON).first()).toBeVisible();
	const box = page.getByLabel("Appeal this trade ban");
	await quietNetwork(page, 6000);
	await box.fill(APPEAL);
	await page.waitForTimeout(300);
	// The text outlives a refresh (#3394).
	await page.reload();
	await expect(box).toHaveValue(APPEAL, { timeout: 30_000 });
	await shoot(page, "12-player-trade-ban");
	await page.getByRole("button", { name: "Send appeal" }).click();
	await expect(page.getByText("Your appeal waits for staff")).toBeVisible();
	await shoot(page, "13-player-appeal-sent");

	const url = await people.partner.api.get<Record<string, string>>(
		"/api/market/trades/url"
	);
	const trade = await api.send("POST", "/api/market/trades", {
		...url.body,
		myCredits: 0.25,
	});
	expect(trade.status).toBe(403);
	await page.goto("/bank/withdraw");
	await expect(page.locator("#withdraw-requirements")).toBeVisible();
	await shoot(page, "14-player-bank-requirements");
});

test("staff answer the appeal", async () => {
	const { page } = people.mod;
	await page.goto("/admin/trade-bans");
	await expect(page.getByText(APPEAL)).toBeVisible();
	await shoot(page, "15-staff-appeals");
	await page.getByRole("button", { name: "Decline", exact: true }).click();
	const dialog = page.getByRole("dialog");
	await dialog.getByLabel("Answer to the player").fill(ANSWER);
	await dialog.getByRole("button", { name: "Decline", exact: true }).click();
	await expect(page.getByText(APPEAL)).toHaveCount(0);

	await people.player.page.goto("/trade-ban");
	await expect(people.player.page.getByText(ANSWER).first()).toBeVisible();
	await shoot(people.player.page, "16-player-appeal-answered");
});

test("an open withdrawal names what its player does not meet", async () => {
	inDatabase("open a withdrawal", OPEN_WITHDRAWAL, { KEY: ROLE_USERS.user });
	const { page } = people.owner;
	await page.goto("/admin/commerce/orders");
	await expect(page.getByText(/Not met/).first()).toBeVisible();
	await shoot(page, "17-staff-withdrawal-queue", "Not met");
	await page.goto("/admin/trade-bot/withdrawal-rules");
	await expect(page.getByRole("heading").first()).toBeVisible();
	await shoot(page, "18-staff-requirement-settings");
	await page.goto("/admin/logs");
	await expect(
		page
			.getByText(/trade ban/i)
			.filter({ visible: true })
			.first()
	).toBeVisible();
	await shoot(page, "19-staff-log");
	await page.goto(`/u/${partnerSteamId}`);
	await expect(page.getByText(/^Trade score/).first()).toBeAttached();
	await shoot(page, "20-profile-header-score");
});
