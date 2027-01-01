// Reactions (#6345) and the emoji picker (#6344), walked on a desktop and a
// phone with pictures: the heart held by mouse and by finger, the author's
// switch on posts and threads, and the picker in every text box.
import { expect, type Locator, test } from "@playwright/test";
import { forceTheme } from "../fixtures";
import { type Api, me, openSession, runId } from "../flows/helpers";
import {
	centre,
	look,
	newReply,
	newThread,
	refusal,
	replyRow,
	threadPath,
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
	FEED,
	openPostMenu,
	POSTS_API,
	postCard,
	postRow,
	sendPost,
} from "./post-kit";
import {
	chipOf,
	expectChip,
	FIRE,
	heartOf,
	hold,
	holdHeart,
	openAll,
	PARTY,
	pickByName,
	pickerOf,
	scrollFrom,
	trayOf,
	wordsIn,
} from "./reactions-kit";

// One after the other: they share players and their drafts.
test.describe.configure({ mode: "default" });

const EMOTE = ":uber:";
const BEFORE = "Good game ";

const reactingPost = async (api: Api, content: string) =>
	(
		await write<{ post: { id: string } }>(api, "POST", POSTS_API, {
			allowReactions: true,
			content,
		})
	).post.id;

const likes = async (api: Api, id: string) =>
	(await api.get<{ post: { likeCount: number } }>(`${POSTS_API}/${id}`)).body
		.post.likeCount;

const expectLiked = (row: Locator, liked: boolean) =>
	expect(heartOf(row)).toHaveAttribute("aria-pressed", String(liked), SLOW);

for (const width of WIDTHS) {
	test(`hold the heart of a post to react (#6345, ${width})`, async ({
		browser,
	}) => {
		test.setTimeout(300_000);
		onlyLocal();
		const writer = await openSession(browser, "admin");
		const id = await reactingPost(
			writer.api,
			`Badwater at eight, who is in? ${runId()}`
		);
		const { comment } = await write<{ comment: { id: string } }>(
			writer.api,
			"POST",
			`${POSTS_API}/${id}/comments`,
			{ content: "I bring the Medic." }
		);
		const player = await look(browser, "user", width);
		const { page } = player;
		const card = postCard(page, id);
		const pick = (name: string) =>
			trayOf(player).getByRole("button", { exact: true, name });

		await test.step("a tap likes, a hold opens the tray", async () => {
			await page.goto(FEED);
			await expect(card).toBeVisible(SLOW);
			await centre(card);
			await pressUntil(player, heartOf(card), () =>
				expect(heartOf(card)).toHaveAttribute("aria-pressed", "true", SOON)
			);
			await expect(trayOf(player)).toHaveCount(0);
			await pressUntil(player, heartOf(card), () =>
				expect(heartOf(card)).toHaveAttribute("aria-pressed", "false", SOON)
			);
			if (width === "phone") {
				await scrollFrom(player, heartOf(card));
				await expect(trayOf(player)).toHaveCount(0);
				await expectLiked(card, false);
			}
			await holdHeart(player, card);
			await expectLiked(card, false);
			await expect(trayOf(player).getByRole("button")).toHaveCount(7);
			await player.shoot("6345-tray");
			await player.press(pick("Fire"));
			await expect(trayOf(player)).toHaveCount(0);
			await expectChip(player, id, FIRE, { count: 1, own: true });
			await expectLiked(card, false);
			await expect.poll(() => likes(player.api, id)).toBe(0);
		});

		await test.step("the plus has every emoji and emote", async () => {
			const add = card.getByRole("button", { name: "Add reaction" });
			await openAll(player, add);
			await player.shoot("6344-reaction-picker");
			await pickByName(player, "party popper");
			await expectChip(player, id, PARTY, { count: 1, own: true });
			await openAll(player, add);
			await pickByName(player, EMOTE, "uber");
			await expect(page.locator(`#reactions-${id} button`)).toHaveCount(3);
			await player.page.reload();
			await expectChip(player, id, PARTY, { count: 1, own: true });
			await expect(page.locator(`#reactions-${id} button`)).toHaveCount(3);
			await centre(card);
			await player.shoot("6345-post");
		});

		await test.step("a comment follows its post, Back keeps it", async () => {
			await page.goto(`/activity/${id}`);
			const row = page.locator(`[id="comment-${comment.id}"]`);
			await holdHeart(player, row);
			await player.press(pick("Fire"));
			await expectChip(player, comment.id, FIRE, { count: 1, own: true });
			await player.shoot("6345-comment");
			await page.goto(FEED);
			await page.goBack();
			await expectChip(player, comment.id, FIRE, { count: 1, own: true });
			await expectChip(player, id, FIRE, { count: 1, own: true });
		});

		await test.step("another player joins in", async () => {
			const other = await look(browser, "mod", width);
			await other.page.goto(`/activity/${id}`);
			await expectChip(other, id, FIRE, { count: 1, own: false });
			await centre(chipOf(other, id, FIRE));
			await pressUntil(other, chipOf(other, id, FIRE), () =>
				expect(chipOf(other, id, FIRE)).toHaveAttribute(
					"aria-pressed",
					"true",
					SOON
				)
			);
			await expectChip(other, id, FIRE, { count: 2, own: true });
			await other.context.close();
			await page.reload();
			await expectChip(player, id, FIRE, { count: 2, own: true });
		});

		await test.step("only one real emoji is a reaction", async () => {
			const path = `${POSTS_API}/${id}/reactions`;
			for (const emoteId of ["ok", PARTY + FIRE, "<b>"]) {
				const answer = await refusal(player.api, "PUT", path, {
					emoteId,
					reacted: true,
				});
				expect(answer, emoteId).toMatch(/^4/);
			}
		});

		await test.step("light, and an iPad", async () => {
			await forceTheme(page, "light");
			await page.goto(FEED);
			await holdHeart(player, card);
			// Also when the page was still loading as the hold began.
			await expectLiked(card, false);
			await player.shoot("6345-tray-light");
			await page.keyboard.press("Escape");
			if (width === "phone") {
				await page.setViewportSize({ height: 1180, width: 820 });
				await holdHeart(player, card);
				await player.shoot("6345-tray-ipad");
				await player.press(
					trayOf(player).getByRole("button", { name: "More reactions" })
				);
				await expect(pickerOf(player)).toBeVisible(SLOW);
				await player.shoot("6344-picker-ipad");
			}
		});
		await player.context.close();
	});

	test(`the author's switch for reactions (#6345, ${width})`, async ({
		browser,
	}) => {
		test.setTimeout(300_000);
		onlyLocal();
		const author = await look(browser, "user", width);
		const { page } = author;
		const reacts = page.getByRole("switch", { name: /^Allow reactions/ });
		const panel = page.getByText("Allow reactions", { exact: true });

		const id =
			await test.step("a new post: off until switched on", async () => {
				await page.goto(FEED);
				const dialog = page.getByRole("dialog", { name: "New post" });
				const box = dialog.getByRole("textbox").first();
				await pressToOpen(
					author,
					page.getByRole("button", { name: "Write a post" }),
					box
				);
				await author.press(box);
				await page.keyboard.type(`Snipers only tonight ${runId()}`);
				await pressToOpen(author, dialog.getByTestId("post-options"), panel);
				await expect(reacts).toHaveAttribute("aria-checked", "false");
				await author.press(reacts);
				await expect(reacts).toHaveAttribute("aria-checked", "true");
				await author.shoot("6345-switch");
				await page.keyboard.press("Escape");
				await expect(panel).toHaveCount(0);
				return sendPost(author, dialog);
			});
		const card = postCard(page, id);
		const add = card.getByRole("button", { name: "Add reaction" });
		const fan = await openSession(browser, "mod");
		const path = `${POSTS_API}/${id}/reactions`;
		const fire = { emoteId: FIRE, reacted: true };
		await write(fan.api, "PUT", path, fire);

		/** Turns them on or off from the menu of the post. */
		const change = async (on: boolean) => {
			await openPostMenu(author, id);
			await author.press(postRow(author, "Post options"));
			await expect(reacts).toHaveAttribute("aria-checked", String(!on), SLOW);
			await author.press(reacts);
			await expect(page.getByText("Post options saved").first()).toBeVisible(
				SLOW
			);
			await expect(reacts).toHaveAttribute("aria-checked", String(on));
			await page.keyboard.press("Escape");
			await expect(panel).toHaveCount(0);
		};
		await test.step("off hides them, on brings them back", async () => {
			await page.goto(FEED);
			await expectChip(author, id, FIRE, { count: 1, own: false });
			await change(false);
			await expect(chipOf(author, id, FIRE)).toHaveCount(0, SLOW);
			await expect(add).toHaveCount(0);
			await hold(author, heartOf(card));
			await expect(trayOf(author)).toHaveCount(0);
			expect(
				await refusal(fan.api, "PUT", path, { ...fire, emoteId: PARTY })
			).toBe("403 REACTIONS_OFF");
			await page.reload();
			await expect(heartOf(card)).toBeVisible(SLOW);
			await expect(chipOf(author, id, FIRE)).toHaveCount(0);
			await change(true);
			await expectChip(author, id, FIRE, { count: 1, own: false });
			await expect(add).toBeVisible();
		});

		await test.step("a new thread: on, and off from its menu", async () => {
			await page.goto("/forum/new");
			await expect(
				page.getByRole("button", { name: "Save draft" })
			).toBeVisible(SLOW);
			await page.getByLabel("Title").fill(`Best Spy hat ${runId()}`);
			await author.press(page.locator("#thread-content"));
			await page.keyboard.type("Mine is the Fancy Fedora.");
			await expect(reacts).toHaveAttribute("aria-checked", "true");
			await centre(reacts);
			await author.shoot("6345-thread-switch");
			await author.press(page.getByRole("button", { name: "Create thread" }));
			await page.waitForURL(/\/forum\/thread\/[a-f0-9]{24}/, SLOW);
			const threadId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
			const forum = `/api/forum/threads/${threadId}/reactions`;
			await write(fan.api, "PUT", forum, fire);
			await page.reload();
			await expectChip(author, threadId, FIRE, { count: 1, own: false });
			const row = (name: string) =>
				page.getByRole(width === "phone" ? "button" : "menuitem", {
					exact: true,
					name,
				});
			const menu = page
				.getByRole("button", { name: "Thread actions" })
				.filter({ visible: true })
				.first();
			await pressToOpen(author, menu, row("Turn reactions off"));
			await author.press(row("Turn reactions off"));
			await expect(chipOf(author, threadId, FIRE)).toHaveCount(0, SLOW);
			expect(await refusal(fan.api, "PUT", forum, fire)).toBe(
				"403 REACTIONS_OFF"
			);
			// The menu is still closing.
			await expect(row("Turn reactions on")).toHaveCount(0, SLOW);
			await pressToOpen(author, menu, row("Turn reactions on"));
			await author.press(row("Turn reactions on"));
			await expectChip(author, threadId, FIRE, { count: 1, own: false });
		});
		await author.context.close();
	});

	test(`one emoji picker in every text box (#6344, ${width})`, async ({
		browser,
	}) => {
		test.setTimeout(300_000);
		onlyLocal();
		// The same words twice in a row would be refused.
		const after = `everyone on ${width}`;
		const other = await openSession(browser, "user2");
		const { steamId } = (await me(other.api)).profile;
		const post = await reactingPost(other.api, `Any Heavy mains? ${runId()}`);
		const thread = await newThread(other.api, `Medic picks ${runId()}`);
		const reply = await newReply(other.api, thread, "Kritz, always.");
		const player = await look(browser, "user", width);
		const { page } = player;

		/** Types, goes back in the text, and adds an emoji and an emote there. */
		const insertIn = async (box: Locator, button: Locator, shot: string) => {
			const pill = page.locator("[data-composer-pill]");
			await expect(box.or(pill).first()).toBeVisible(SLOW);
			if (await pill.isVisible()) {
				await pressToOpen(player, pill, box);
			}
			await player.press(box);
			await page.keyboard.type(BEFORE + after);
			for (const _ of after) {
				await page.keyboard.press("ArrowLeft");
			}
			await pressToOpen(player, button, pickerOf(player));
			const tab = pickerOf(player).getByRole("tab", {
				exact: true,
				name: "Emoji",
			});
			await player.press(tab);
			await expect(
				pickerOf(player).getByTitle("grinning face", { exact: true }).first()
			).toBeVisible(SLOW);
			await player.shoot(`6344-${shot}`);
			await pickByName(player, "party popper");
			await expect.poll(() => wordsIn(box)).toContain(BEFORE + PARTY + after);
			await pressToOpen(player, button, pickerOf(player));
			await pickByName(player, EMOTE, "uber");
			await expect
				.poll(() => wordsIn(box))
				.toContain(BEFORE + PARTY + EMOTE + after);
		};
		const emojiButton = (within: Locator) =>
			within.getByRole("button", {
				name: /^(?:Add an emoji|Emotes and emoji)$/u,
			});
		const answerBox = page.getByRole("textbox", {
			name: /^(?:Reply|Add a comment|Write a comm)/u,
		});

		await test.step("the post window", async () => {
			await page.goto(FEED);
			const dialog = page.getByRole("dialog", { name: "New post" });
			const box = dialog.getByRole("textbox").first();
			await pressToOpen(
				player,
				page.getByRole("button", { name: "Write a post" }),
				box
			);
			await insertIn(box, emojiButton(dialog), "post-window");
			const id = await sendPost(player, dialog);
			await page.goto(`/activity/${id}`);
			await expect(postCard(page, id)).toContainText(BEFORE + PARTY, SLOW);
		});

		await test.step("a comment", async () => {
			await page.goto(`/activity/${post}`);
			const composer = page.locator("[data-comment-composer]");
			await insertIn(answerBox, emojiButton(composer), "comment");
			await player.press(
				composer.getByRole("button", { exact: true, name: "Comment" })
			);
			await expect(page.getByText(BEFORE + PARTY).first()).toBeVisible(SLOW);
		});

		await test.step("a forum reply, and a reaction with an emoji", async () => {
			await page.goto(threadPath(thread));
			const button = replyRow(player, reply).getByRole("button", {
				name: /^React to /,
			});
			await expect(button).toBeVisible(SLOW);
			await centre(button);
			await openAll(player, button);
			await pickByName(player, "party popper");
			await expectChip(player, reply, PARTY, { count: 1, own: true });
			await player.shoot("6344-forum-reaction");
			await page.reload();
			await expectChip(player, reply, PARTY, { count: 1, own: true });
			await insertIn(
				answerBox,
				emojiButton(page.locator("main")).filter({ visible: true }).last(),
				"forum-reply"
			);
		});

		for (const [name, path] of [
			["chat", "/chat?channel=global"],
			["private-message", `/messages/${steamId}`],
		] as const) {
			await test.step(name, async () => {
				await page.goto(path);
				const box = page.locator("textarea").filter({ visible: true }).last();
				await expect(box).toBeEnabled(SLOW);
				await insertIn(
					box,
					page
						.getByRole("button", { name: "Emotes and emoji" })
						.filter({ visible: true })
						.last(),
					name
				);
				await player.press(
					page
						.getByRole("button", { name: "Send message" })
						.filter({ visible: true })
						.last()
				);
				await expect(
					page
						.getByRole("log")
						.getByText(BEFORE + PARTY)
						.last()
				).toBeVisible(SLOW);
			});
		}
		await player.context.close();
	});
}
