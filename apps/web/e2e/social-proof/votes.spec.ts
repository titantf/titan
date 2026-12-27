// Community votes on a desktop and a phone, with pictures: the category badge
// and the board's filter (#399), and the notifications about a new vote or
// forum poll and about its result, with the settings that turn them off (#262).
//
// The scheduler is off in e2e (scripts/e2e.ts: JOBS_ENABLED=false), so an admin
// runs the real `vote-notices` job through the staff route for it. Database
// writes here only move time: the two minutes before an announcement, the day
// between two of one author, and the end of a poll.
import { type Browser, expect, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { type Api, me, openSession, runId } from "../flows/helpers";
import { inDatabase } from "../two-step/kit";
import { centre, pressAbove, threadPath } from "./forum-kit";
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

const CREATE = /^Create \(1 \/ \d+ tickets\)$/;
const VOTE_PAGE = /\/forum\/votes\/([a-f0-9]{24})$/;
const PREFS = "/api/core/settings/notifications";
const BOTH_ON = { newVotes: true, voteResults: true };
/** The shortest a poll here can be, in seconds; `POLL_OVER` goes past it. */
const POLL_SECONDS = 3600;

/** Five minutes later for a new vote or poll, and a day for its author. */
const LATER = `
	const { ObjectId } = db.mongoose.Types;
	const kind = process.env.KIND;
	const { matchedCount } = await db.VoteNoticeModel.collection.updateOne(
		{ kind, subjectId: new ObjectId(process.env.SUBJECT_ID) },
		{ $set: { createdAt: new Date(Date.now() - 5 * 60_000) } }
	);
	if (matchedCount !== 1) {
		throw new Error("nothing waits to be announced");
	}
	await db.PushOnceModel.collection.updateOne(
		{ key: kind + "-new:" + user._id },
		{ $set: { expiresAt: new Date(Date.now() - 1000) } }
	);
`;

/** As if the poll had been made two hours ago. */
const POLL_OVER = `
	const { ObjectId } = db.mongoose.Types;
	const { matchedCount } = await db.PollModel.collection.updateOne(
		{ _id: new ObjectId(process.env.SUBJECT_ID) },
		{ $set: { createdAt: new Date(Date.now() - 2 * 60 * 60_000) } }
	);
	if (matchedCount !== 1) {
		throw new Error("no such poll");
	}
`;

interface Notice {
	href: string;
	/** The row's title and message. */
	says: string;
	/** What to search the notifications for: the question. */
	words: string;
}

// The settings and follows of the same players change in two of these tests.
test.describe.configure({ mode: "default" });

const votePath = (id: string) => `/forum/votes/${id}`;

/** Every vote costs its author one Voting Ticket; the shop sells them. */
async function buyTicket(api: Api): Promise<void> {
	const found = await api.get<{ items: { id: string; name: string }[] }>(
		"/api/commerce/shop/items?search=Voting%20Ticket"
	);
	const ticket = found.body.items.find(({ name }) => name === "Voting Ticket");
	expect(ticket, "the shop sells Voting Tickets").toBeDefined();
	await write(api, "POST", "/api/commerce/shop/buy", { itemId: ticket?.id });
}

/** Both kinds are `mod`'s in these walks. */
function later(kind: "forum-poll" | "vote", id: string) {
	inDatabase("pass the time before it is announced", LATER, {
		KEY: ROLE_USERS.mod,
		KIND: kind,
		SUBJECT_ID: id,
	});
}

/** One run of the real job, asked for by an admin. 409: another one runs. */
async function runJob(admin: Api): Promise<void> {
	let said = "";
	await expect(async () => {
		const { body, status } = await admin.send(
			"POST",
			"/api/jobs/vote-notices/run"
		);
		said = JSON.stringify(body);
		expect(status, said).not.toBe(409);
	}).toPass({ intervals: [2000], timeout: 30_000 });
	expect(said).toContain('"status":"ok"');
}

/** The default again: both kinds of notification on. */
async function switchOn(browser: Browser): Promise<void> {
	for (const role of ["user", "user2", "modNew"] as const) {
		const { api, context } = await openSession(browser, role);
		await write(api, "PATCH", PREFS, BOTH_ON);
		await context.close();
	}
}

/** Follows or unfollows; whether the player was followed before. */
async function follow(api: Api, steamId: string, following: boolean) {
	const path = `/api/social/follows/${steamId}`;
	const before = await api.get<{ following: boolean }>(path);
	expect(before.status).toBe(200);
	await write(api, "PUT", path, { following });
	return before.body.following;
}

/** Turns one kind of notification off in Settings → General. */
async function switchOff(
	{ page, press, shoot }: Screen,
	name: "New votes" | "Vote results",
	shot: string
): Promise<void> {
	const flag = page.getByRole("switch", { exact: true, name });
	await page.goto("/settings/general");
	await expect(flag).toBeChecked(SLOW);
	await centre(flag);
	const saved = page.waitForResponse(
		(res) => res.url().endsWith(PREFS) && res.request().method() === "PATCH"
	);
	await press(flag);
	expect((await saved).status()).toBe(200);
	await page.reload();
	await expect(flag).not.toBeChecked(SLOW);
	await centre(flag);
	await shoot(shot);
}

/** Opens their notifications about it: `check` holds, also after a reload. */
async function openNotices(
	{ page, shoot }: Screen,
	words: string,
	shot: string,
	check: () => Promise<void>
): Promise<void> {
	await page.goto(`/notifications?q=${encodeURIComponent(words)}`);
	await check();
	await shoot(shot);
	await page.reload();
	await check();
}

const noticesOf = ({ page }: Screen, { href }: Notice) =>
	page.locator(`main a[href="${href}"]`);

/** Their notifications about it are this one row. */
async function expectTold(screen: Screen, notice: Notice, shot: string) {
	const row = screen.page.getByRole("link", { name: notice.says });
	await openNotices(screen, notice.words, shot, async () => {
		await expect(row).toBeVisible(SLOW);
		await expect(row).toHaveAttribute("href", notice.href);
		await expect(noticesOf(screen, notice)).toHaveCount(1);
	});
	return row;
}

const expectNotTold = (screen: Screen, notice: Notice, shot: string) =>
	openNotices(screen, notice.words, shot, async () => {
		await expect(
			screen.page.getByText(`Nothing mentions "${notice.words}".`)
		).toBeVisible(SLOW);
		await expect(noticesOf(screen, notice)).toHaveCount(0);
	});

/** Picks an option of the open vote or poll and sends it. */
async function castVote({ page, press }: Screen, option: string) {
	const row = page.locator("label").filter({ hasText: option });
	const send = page.getByRole("button", { exact: true, name: "Vote" });
	await expect(row).toBeVisible(SLOW);
	await centre(row);
	await expect(async () => {
		await press(row);
		await expect(send).toBeEnabled({ timeout: 3000 });
	}).toPass({ timeout: 30_000 });
	await press(send);
	await expect(send).toHaveCount(0, SLOW);
}

/** The badge beside the title on the vote's own page. */
const titleBadge = ({ page }: Screen, title: string, name: string) =>
	page
		.getByRole("heading", { exact: true, level: 1, name: title })
		.locator("..")
		.getByText(name, { exact: true });

const categoryButton = ({ page }: Screen, name: string) =>
	page
		.getByRole("group", { exact: true, name: "Category" })
		.getByRole("button", { exact: true, name });

const boardCard = ({ page }: Screen, id: string) =>
	page.locator(`main a[href="${votePath(id)}"]`);

/** Presses its category above the board, then the other; each also reloaded. */
async function expectFiltered(
	screen: Screen,
	id: string,
	badge: "Bug" | "Suggestion"
): Promise<void> {
	const { page, press, shoot } = screen;
	const card = boardCard(screen, id);
	const mark = card.getByText(badge, { exact: true });
	await expect(mark).toBeVisible(SLOW);
	for (const [name, count] of [
		[`${badge}s`, 1],
		[badge === "Bug" ? "Suggestions" : "Bugs", 0],
	] as const) {
		const link = page
			.getByRole("navigation", { exact: true, name: "Vote category" })
			.getByRole("link", { exact: true, name });
		const filtered = async () => {
			await expect(link).toHaveAttribute("aria-current", "page", SLOW);
			await expect(card).toHaveCount(count);
			await expect(mark).toHaveCount(count);
		};
		await press(link);
		await filtered();
		await page.reload();
		await filtered();
		const shot = `399-board-${badge}-${count ? "kept" : "hidden"}`;
		await shoot(shot.toLowerCase());
	}
}

test("a vote's category shows as a badge and filters the board (#399)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const title = `Respawn timer stuck ${run}`;
			const screen = await openScreen(browser, "modNew", width);
			const { api, page, press, shoot } = screen;
			// Not "user" or "user2": other walks count the money of those two.
			await buyTicket(api);
			await page.goto("/forum/votes/new");
			await page.locator("#vote-title").fill(title, SLOW);
			const bug = categoryButton(screen, "Bug");
			await press(bug);
			await expect(bug).toHaveAttribute("aria-pressed", "true");
			await shoot("399-form");
			await page.getByLabel("Option 1", { exact: true }).fill("Fix it first");
			await page.getByLabel("Option 2", { exact: true }).fill("It can wait");
			await pressAbove(screen, CREATE);
			await page.waitForURL(VOTE_PAGE, SLOW);
			const id = VOTE_PAGE.exec(page.url())?.[1] ?? "";
			const madeAs = titleBadge(screen, title, "Bug");
			await expect(madeAs).toBeVisible(SLOW);
			await page.reload();
			await expect(madeAs).toBeVisible(SLOW);
			await shoot("399-vote-bug");

			await page.goto(`/forum/votes?search=${run}`);
			await expectFiltered(screen, id, "Bug");

			await page.goto(votePath(id));
			await press(page.getByRole("link", { exact: true, name: "Edit" }));
			await expect(bug).toHaveAttribute("aria-pressed", "true", SLOW);
			const suggestion = categoryButton(screen, "Suggestion");
			await press(suggestion);
			await expect(suggestion).toHaveAttribute("aria-pressed", "true");
			await expect(bug).toHaveAttribute("aria-pressed", "false");
			await pressAbove(screen, "Save");
			await page.waitForURL(VOTE_PAGE, SLOW);
			const changed = async () => {
				await expect(titleBadge(screen, title, "Suggestion")).toBeVisible(SLOW);
				await expect(madeAs).toHaveCount(0);
			};
			// At once: the page may not show the vote as it was before the edit.
			await changed();
			await page.reload();
			await changed();
			await shoot("399-vote-suggestion");

			await page.goto(`/forum/votes?search=${run}`);
			await expectFiltered(screen, id, "Suggestion");
			await screen.context.close();
		});
	}
});

/** A vote of `mod` that two players hear about, vote in and see closed. */
async function walkVote(browser: Browser, admin: Api, mod: Api, width: Width) {
	const words = `Night maps again ${runId()}`;
	const option = "Yes, twice a week";
	const { user: author } = await me(mod);
	const wantsNew = await openScreen(browser, "user", width);
	const wantsResult = await openScreen(browser, "user2", width);
	await switchOn(browser);
	await switchOff(wantsNew, "Vote results", "262-settings-results-off");
	await switchOff(wantsResult, "New votes", "262-settings-new-off");

	await buyTicket(mod);
	const { id } = await write<{ id: string }>(
		mod,
		"POST",
		"/api/workshop/votes",
		{ options: [option, "No, day maps only"], title: words }
	);
	const href = votePath(id);
	const opened: Notice = {
		href,
		says: `New vote. ${author.name} started a vote: "${words}"`,
		words,
	};
	later("vote", id);
	await runJob(admin);
	const row = await expectTold(wantsNew, opened, "262-vote-new-told");
	await expectNotTold(wantsResult, opened, "262-vote-new-off");

	// The notification opens the vote. Both vote, whatever they switched off.
	await wantsNew.press(row);
	await wantsNew.page.waitForURL(VOTE_PAGE, SLOW);
	expect(new URL(wantsNew.page.url()).pathname).toBe(href);
	await wantsResult.page.goto(href);
	for (const screen of [wantsNew, wantsResult]) {
		await castVote(screen, option);
		await screen.page.reload();
		await expect(
			screen.page.getByRole("heading", { exact: true, level: 1, name: words })
		).toBeVisible(SLOW);
		await expect(
			screen.page.getByRole("heading", { exact: true, name: "Cast your vote" })
		).toHaveCount(0);
	}

	const staff = await openScreen(browser, "mod", width);
	const { page } = staff;
	const main = page.locator("main");
	await page.goto(href);
	const dialog = page.getByRole("dialog", { exact: true, name: "Close vote" });
	await pressToOpen(
		staff,
		main.getByRole("button", { exact: true, name: "Close" }),
		dialog
	);
	await dialog.getByRole("textbox", { name: "Reason" }).fill("Enough votes");
	await staff.press(
		dialog.getByRole("button", { exact: true, name: "Close vote" })
	);
	// Not the notification about it, which a toast may show too.
	const closed = main.getByText("Vote Closed", { exact: true });
	await expect(closed).toBeVisible(SLOW);
	await page.reload();
	await expect(closed).toBeVisible(SLOW);
	await staff.shoot("262-vote-closed");
	await staff.context.close();

	await runJob(admin);
	const says = `Vote results. ${option} won with 100% of the votes: "${words}"`;
	await expectTold(wantsResult, { href, says, words }, "262-vote-result-told");
	// Still the one row about the new vote, none about the result.
	await expectTold(wantsNew, opened, "262-vote-result-off");
	await wantsNew.context.close();
	await wantsResult.context.close();
}

test("players hear of a new vote and of its result, unless switched off (#262)", async ({
	browser,
}) => {
	test.setTimeout(420_000);
	onlyLocal();
	const admin = await openSession(browser, "admin");
	const mod = await openSession(browser, "mod");
	try {
		for (const width of WIDTHS) {
			await test.step(width, () =>
				walkVote(browser, admin.api, mod.api, width)
			);
		}
	} finally {
		await switchOn(browser);
	}
});

/** A poll in a thread of `mod`: two followers and one who does not follow. */
async function walkPoll(browser: Browser, admin: Api, mod: Api, width: Width) {
	const words = `Which map on Friday ${runId()}`;
	const option = "Badwater Basin";
	const { user: author } = await me(mod);
	const { id: threadId } = await write<{ id: string }>(
		mod,
		"POST",
		"/api/forum/threads",
		{
			message: "Pick one for the evening.",
			poll: {
				length: POLL_SECONDS,
				options: [option, "Gold Rush"],
				question: words,
			},
			// Not the question: the search has to find the poll's own notification.
			title: `Friday evening ${runId()}`,
		}
	);
	const thread = await mod.get<{ poll: { id: string } }>(
		`/api/forum/threads/${threadId}`
	);
	const pollId = thread.body.poll.id;
	const href = threadPath(threadId);
	const opened: Notice = {
		href,
		says: `New Poll. ${author.name} posted a poll: "${words}"`,
		words,
	};
	const wantsNew = await openScreen(browser, "user", width);
	const wantsResult = await openScreen(browser, "user2", width);
	const stranger = await openScreen(browser, "modNew", width);

	later("forum-poll", pollId);
	await runJob(admin);
	const row = await expectTold(wantsNew, opened, "262-poll-new-told");
	await expectNotTold(wantsResult, opened, "262-poll-new-off");
	await expectNotTold(stranger, opened, "262-poll-not-a-follower");
	await stranger.context.close();

	await wantsNew.press(row);
	await expect(wantsNew.page).toHaveURL((url) => url.pathname === href, SLOW);
	await wantsResult.page.goto(href);
	for (const screen of [wantsNew, wantsResult]) {
		const { page } = screen;
		await expect(
			page.getByRole("heading", { exact: true, name: `Poll: ${words}` })
		).toBeVisible(SLOW);
		await castVote(screen, option);
		const mine = page.getByLabel("Your vote", { exact: true });
		await expect(mine).toBeVisible(SLOW);
		await page.reload();
		await expect(mine).toBeVisible(SLOW);
	}
	await wantsResult.shoot("262-poll-voted");

	inDatabase("end the poll", POLL_OVER, {
		KEY: ROLE_USERS.mod,
		SUBJECT_ID: pollId,
	});
	await runJob(admin);
	const says = `Poll results. ${option} won with 100% of the votes: "${words}"`;
	await expectTold(wantsResult, { href, says, words }, "262-poll-result-told");
	await expectTold(wantsNew, opened, "262-poll-result-off");
	await wantsNew.context.close();
	await wantsResult.context.close();
}

test("followers hear of a poll in a thread, and voters of its result (#262)", async ({
	browser,
}) => {
	test.setTimeout(420_000);
	onlyLocal();
	const admin = await openSession(browser, "admin");
	const mod = await openSession(browser, "mod");
	const { steamId } = (await me(mod.api)).profile;
	const players = [
		{ follows: true, off: "voteResults", role: "user" },
		{ follows: true, off: "newVotes", role: "user2" },
		{ follows: false, off: null, role: "modNew" },
	] as const;
	const undo: (() => Promise<unknown>)[] = [() => switchOn(browser)];
	try {
		await switchOn(browser);
		for (const { follows, off, role } of players) {
			const { api } = await openSession(browser, role);
			if (off) {
				await write(api, "PATCH", PREFS, { [off]: false });
			}
			const followed = await follow(api, steamId, follows);
			undo.push(() => follow(api, steamId, followed));
		}
		for (const width of WIDTHS) {
			await test.step(width, () =>
				walkPoll(browser, admin.api, mod.api, width)
			);
		}
	} finally {
		for (const back of undo) {
			await back();
		}
	}
});
