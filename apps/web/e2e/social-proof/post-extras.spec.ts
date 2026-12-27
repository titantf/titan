// What a post and a forum reply can carry, walked on a desktop and a phone,
// with pictures: a poll in the activity feed (#354), a highlight bought with
// gems and taken away by staff (#345), and emote reactions on a reply (#1235).
import { compactNumber } from "@hype/contracts/number-format";
import { expect, type Locator, test } from "@playwright/test";

import { type Api, me, openSession, runId } from "../flows/helpers";
import {
	centre,
	type Look,
	look,
	newReply,
	newThread,
	refusal,
	replyRow,
	threadPath,
	titleMark,
} from "./forum-kit";
import {
	onlyLocal,
	pressToOpen,
	pressUntil,
	SLOW,
	SOON,
	WIDTHS,
	write,
} from "./kit";
import {
	endPoll,
	expectHighlight,
	expectNoRows,
	FEED,
	gemsOf,
	newPost,
	openPostMenu,
	optionId,
	POSTS_API,
	pollOf,
	postCard,
	postPoll,
	postRow,
	refusedPost,
} from "./post-kit";

// One after the other: they share players, whose posts and gems are counted.
test.describe.configure({ mode: "default" });

const BUY = /^Highlight this post for/;
/** What the dialog asks for a highlight. */
const PRICE = 1000;
/** An emote of the demo data. */
const EMOTE = "uber";

interface Reaction {
	count: number;
	emote: { id: string; name: string };
	mine: boolean;
	reactors: string[];
}

test("a poll in the feed hides its results until you vote or it ends (#354)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const admin = await openSession(browser, "admin");
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const question = `Which map on ${width}, run ${run}?`;
			const [first, second] = [`Upward ${run}`, `Badwater ${run}`];

			const author = await look(browser, "user", width);
			await author.page.goto(FEED);
			const id = await postPoll(author, `Vote with me ${run}`, question, [
				first,
				second,
			]);
			await expect(postCard(author.page, id)).toContainText(question, SLOW);
			await author.context.close();

			// Somebody votes first, so there is a result to hide.
			const votes = `${POSTS_API}/${id}/poll/vote`;
			const open = await pollOf(admin.api, id);
			await write(admin.api, "POST", votes, {
				optionId: optionId(open, first),
			});

			const voter = await look(browser, "user2", width);
			const { page } = voter;
			await page.goto(FEED);
			const poll = postCard(page, id).locator("[data-post-poll]");
			await expect(poll).toContainText(`Poll: ${question}`, SLOW);
			await expect(poll).toContainText("· 1 vote");
			await expect(poll.getByRole("radio")).toHaveCount(2);
			await expect(poll).not.toContainText("%");
			// Not in what the page was sent either.
			const hidden = await pollOf(voter.api, id);
			expect(hidden).toMatchObject({ myVote: null, resultsHidden: true });
			expect(hidden.options.map((o) => o.votes)).toEqual([0, 0]);
			await centre(poll);
			await voter.shoot("354-before-vote");

			const choice = poll.getByRole("radio", { name: second });
			const vote = poll.getByRole("button", { exact: true, name: "Vote" });
			await expect(vote).toBeDisabled();
			await voter.press(choice);
			await expect(choice).toBeChecked();
			await voter.press(vote);
			const results = async () => {
				await expect(poll).toContainText("· 2 votes", SLOW);
				const mine = poll.locator("li").filter({ hasText: second });
				await expect(mine).toContainText("1 · 50%");
				await expect(mine.getByLabel("Your vote")).toBeVisible();
				const other = poll.locator("li").filter({ hasText: first });
				await expect(other).toContainText("1 · 50%");
				await expect(other.getByLabel("Your vote")).toHaveCount(0);
				// Nothing is left to vote with.
				await expect(poll.getByRole("radio")).toHaveCount(0);
				await expect(vote).toHaveCount(0);
			};
			await results();
			await page.reload();
			await results();
			await centre(poll);
			await voter.shoot("354-results");

			// Nor does the server take another vote, for either option.
			for (const name of [first, second]) {
				expect(
					await refusedPost(voter.api, votes, {
						optionId: optionId(hidden, name),
					})
				).toBe("409 ALREADY_VOTED");
			}
			const kept = await pollOf(voter.api, id);
			expect(kept.totalVotes).toBe(2);
			expect(kept.myVote).toBe(optionId(kept, second));
			await voter.context.close();

			// Somebody who never voted: a form now, the results once it ended.
			const late = await look(browser, "mod", width);
			const ended = postCard(late.page, id).locator("[data-post-poll]");
			await late.page.goto(FEED);
			await expect(ended.getByRole("radio")).toHaveCount(2, SLOW);
			await expect(ended).not.toContainText("%");
			endPoll(open.id);
			for (const _ of ["ended", "still ended"]) {
				await late.page.reload();
				await expect(ended).toContainText("expired", SLOW);
				await expect(ended).toContainText("· 2 votes");
				for (const name of [first, second]) {
					await expect(
						ended.locator("li").filter({ hasText: name })
					).toContainText("1 · 50%");
				}
				await expect(ended.getByRole("radio")).toHaveCount(0);
				await expect(ended.getByRole("button", { name: "Vote" })).toHaveCount(
					0
				);
			}
			await expect(ended.getByLabel("Your vote")).toHaveCount(0);
			await centre(ended);
			await late.shoot("354-ended");
			expect(
				await refusedPost(late.api, votes, { optionId: optionId(open, first) })
			).toBe("400 POLL_EXPIRED");
			await late.context.close();
		});
	}
});

test("a highlight costs its price, shows to others, and staff end it for good (#345)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const author = await look(browser, "user2", width);
			const { api, page } = author;
			// The post may pay a daily reward, so it goes out before the count.
			const id = await newPost(api, `Scrim at nine, ${width} ${runId()}`);
			await page.goto(FEED);
			await expectHighlight(author, id, false);
			const before = await gemsOf(api);
			expect(before, "gems of the demo player").toBeGreaterThanOrEqual(PRICE);

			await openPostMenu(author, id);
			await author.press(postRow(author, "Highlight"));
			const buy = page.getByRole("alertdialog", { name: BUY });
			await expect(buy).toContainText(
				`${PRICE.toLocaleString("en-US")} gems`,
				SLOW
			);
			await expect(buy).toContainText(`${compactNumber(before)} gems.`);
			await author.shoot("345-dialog");
			await author.press(
				buy.getByRole("button", { exact: true, name: "Highlight" })
			);
			await expect(buy).toHaveCount(0);
			await expectHighlight(author, id, true);
			const after = before - PRICE;
			expect(await gemsOf(api)).toBe(after);
			await page.reload();
			await expectHighlight(author, id, true);
			if (width === "desktop") {
				// The balance in the side bar; a phone has it in the account sheet.
				await expect(page.getByTestId("balances")).toHaveAttribute(
					"title",
					new RegExp(`Gems: ${after.toLocaleString("en-US")},`)
				);
			}
			await centre(postCard(page, id));
			await author.shoot("345-author");
			await expectNoRows(author, id, ["Highlight"]);

			const other = await look(browser, "user", width);
			await other.page.goto(FEED);
			await expectHighlight(other, id, true);
			await expectNoRows(other, id, ["Highlight", "Remove highlight"]);
			await centre(postCard(other.page, id));
			await other.shoot("345-others");

			const staff = await look(browser, "mod", width);
			await staff.page.goto(FEED);
			await expectHighlight(staff, id, true);
			await openPostMenu(staff, id);
			await staff.press(postRow(staff, "Remove highlight"));
			const remove = staff.page.getByRole("alertdialog", {
				name: "Remove this highlight?",
			});
			await expect(remove).toBeVisible(SLOW);
			await staff.shoot("345-remove-dialog");
			await staff.press(
				remove.getByRole("button", { exact: true, name: "Remove" })
			);
			await expect(remove).toHaveCount(0);
			await expectHighlight(staff, id, false);
			await staff.page.reload();
			await expectHighlight(staff, id, false);
			await staff.context.close();

			await other.page.reload();
			await expectHighlight(other, id, false);
			await centre(postCard(other.page, id));
			await other.shoot("345-removed");
			await other.context.close();

			// The author can't buy it again, and gets and loses no gems.
			await page.reload();
			await expectHighlight(author, id, false);
			await expectNoRows(author, id, ["Highlight"]);
			expect(
				await refusedPost(api, `${POSTS_API}/${id}/highlight`, { gems: PRICE })
			).toBe("409 HIGHLIGHT_REMOVED");
			expect(await gemsOf(api)).toBe(after);
			await author.context.close();
		});
	}
});

/** A finger on this until `until` passes. */
async function hold({ page }: Look, on: Locator, until: () => Promise<void>) {
	const box = await on.boundingBox();
	if (!box) {
		throw new Error("nothing on the screen to hold");
	}
	const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	const cdp = await page.context().newCDPSession(page);
	const finger = (type: "touchEnd" | "touchStart") =>
		cdp.send("Input.dispatchTouchEvent", {
			touchPoints: type === "touchStart" ? [at] : [],
			type,
		});
	await finger("touchStart");
	try {
		await until();
	} finally {
		await finger("touchEnd");
		await cdp.detach();
	}
}

/** Longer than a popup takes to close and fade after the finger lifts. */
const STAYS_MS = 1000;

/**
 * Who reacted, on the screen: under the mouse, or while a finger holds it. On a
 * phone the names stay when the finger lifts, until the next touch (#2874).
 */
async function expectNames(screen: Look, mark: Locator, names: string[]) {
	const tip = screen.page
		.locator('[data-slot="tooltip-content"]')
		.filter({ hasText: `reacted with :${EMOTE}:` });
	const shows = async () => {
		await expect(tip).toBeVisible({ timeout: 3000 });
		for (const name of names) {
			await expect(tip).toContainText(name, { timeout: 3000 });
		}
	};
	await centre(mark);
	// The page may not listen at once.
	await expect(async () => {
		if (screen.width === "phone") {
			await hold(screen, mark, shows);
		} else {
			// Off it first, at the right edge: on the left the menu opens and
			// slides the page away under the mouse.
			const right = (screen.page.viewportSize()?.width ?? 0) - 20;
			await screen.page.mouse.move(right, 300);
			await mark.hover();
			await shows();
		}
	}).toPass({ timeout: 45_000 });
	if (screen.width === "phone") {
		// Not tried again: a popup that closes by itself fails here. After a touch
		// the browser may send a mouse that leaves, but not every time.
		await mark.dispatchEvent("mouseleave");
		await screen.page.waitForTimeout(STAYS_MS);
		await shows();
	}
}

/** EMOTE on a thread's only reply as this player gets it: count, own, who. */
async function reactionOf(api: Api, threadId: string) {
	const res = await api.get<{ items: { reactions?: Reaction[] }[] }>(
		`/api/forum/threads/${threadId}/comments`
	);
	const found = res.body.items[0]?.reactions?.find(
		({ emote }) => emote.name === EMOTE
	);
	return found
		? {
				count: found.count,
				mine: found.mine,
				who: found.reactors.toSorted(),
			}
		: null;
}

test("players react to a reply with an emote until the thread is locked (#1235)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const admin = await openSession(browser, "admin");
	const writer = await openSession(browser, "user2");
	const writerName = (await me(writer.api)).user.name;
	for (const width of WIDTHS) {
		await test.step(width, async () => {
			const run = runId();
			const threadId = await newThread(admin.api, `Medic picks ${run}`);
			const id = await newReply(writer.api, threadId, `Kritz, always ${run}`);
			/** The emote under the reply, with its count. */
			const mark = ({ page }: Look) =>
				page
					.locator(`#reactions-${id}`)
					.getByRole("button")
					.filter({ has: page.getByRole("img", { name: `:${EMOTE}:` }) });
			const reactButton = (screen: Look) =>
				replyRow(screen, id).getByRole("button", {
					exact: true,
					name: `React to ${writerName}`,
				});
			const expectMark = async (screen: Look, count: number, own: boolean) => {
				await expect(mark(screen)).toHaveText(`${count}`, SLOW);
				await expect(mark(screen)).toHaveAttribute("aria-pressed", `${own}`);
			};

			const player = await look(browser, "user", width);
			const playerName = (await me(player.api)).user.name;
			await player.page.goto(threadPath(threadId));
			await expect(reactButton(player)).toBeVisible(SLOW);
			await expect(mark(player)).toHaveCount(0);
			await centre(replyRow(player, id));
			const picker =
				width === "phone"
					? player.page.getByRole("dialog", { name: "Emotes" })
					: player.page.locator('[data-slot="popover-content"]');
			const emote = picker.getByTitle(`:${EMOTE}:`, { exact: true });
			await pressToOpen(player, reactButton(player), emote);
			await player.shoot("1235-picker");
			await player.press(emote);
			await expect(picker).toHaveCount(0);
			await expectMark(player, 1, true);
			// It shows before the server has it.
			await expect
				.poll(() => reactionOf(player.api, threadId))
				.toEqual({ count: 1, mine: true, who: [playerName] });
			await player.page.reload();
			await expectMark(player, 1, true);
			await centre(replyRow(player, id));
			await player.shoot("1235-reacted");

			// Another player sees it and who it is from, and joins in.
			const other = await look(browser, "mod", width);
			const otherName = (await me(other.api)).user.name;
			await other.page.goto(threadPath(threadId));
			await expectMark(other, 1, false);
			await centre(replyRow(other, id));
			await expectNames(other, mark(other), [playerName]);
			await other.shoot("1235-others");
			// Holding the emote did not press it.
			await expectMark(other, 1, false);
			expect(await reactionOf(other.api, threadId)).toEqual({
				count: 1,
				mine: false,
				who: [playerName],
			});
			await other.press(mark(other));
			await expectMark(other, 2, true);
			await expect
				.poll(() => reactionOf(other.api, threadId))
				.toEqual({
					count: 2,
					mine: true,
					who: [playerName, otherName].toSorted(),
				});

			// Taking it back leaves the other player's.
			await player.page.reload();
			await expectMark(player, 2, true);
			await pressUntil(player, mark(player), () =>
				expect(mark(player)).toHaveAttribute("aria-pressed", "false", SOON)
			);
			await expectMark(player, 1, false);
			await expect
				.poll(() => reactionOf(player.api, threadId))
				.toEqual({ count: 1, mine: false, who: [otherName] });
			await player.page.reload();
			await expectMark(player, 1, false);
			await other.page.reload();
			await expectMark(other, 1, true);
			await other.context.close();

			await write(admin.api, "PATCH", `/api/forum/staff/threads/${threadId}`, {
				locked: true,
			});
			await player.page.reload();
			await expect(titleMark(player, "Locked")).toBeVisible(SLOW);
			await expectMark(player, 1, false);
			await expect(mark(player)).toBeDisabled();
			await expect(reactButton(player)).toHaveCount(0);
			await expectNames(player, mark(player), [otherName]);
			await player.shoot("1235-locked");
			const emotes = await player.api.get<{
				all: Reaction["emote"][];
				favourites: Reaction["emote"][];
				mine: Reaction["emote"][];
			}>("/api/forum/emotes");
			const { all, favourites, mine } = emotes.body;
			const emoteId = [...all, ...favourites, ...mine].find(
				({ name }) => name === EMOTE
			)?.id;
			expect(
				await refusal(
					player.api,
					"PUT",
					`/api/forum/comments/${id}/reactions`,
					{ emoteId, reacted: true }
				)
			).toBe("403 THREAD_LOCKED");
			expect(await reactionOf(player.api, threadId)).toEqual({
				count: 1,
				mine: false,
				who: [otherName],
			});
			await player.context.close();
		});
	}
});
