// Player forms after a lost answer or a slow save, on a desktop and a phone,
// with pictures: a ticket and its reply are sent once (#5325), Settings read
// the trade URL and the birthday again (#5326), what is typed during a save
// stays (#5327), a pasted email code keeps its last digit (#5328), and one
// edit in the workshop is one line of its changelog (#5329).
import type { EmailStatus } from "@hype/contracts/email-topics";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { type Api, clearRewards, runId } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { inDatabase, signIn } from "../two-step/kit";
import { centre, pressAbove } from "./forum-kit";
import { pressToOpen, type Screen, SLOW, write } from "./kit";
import {
	countMine,
	loseNextAnswer,
	shootAt,
	UNKNOWN,
	walk,
} from "./lost-answer";

/** A demo player of no other walk. */
const PLAYER = "u35";
const TICKETS = "/api/support/tickets";
const TICKET_PAGE = /\/tickets\/\d+$/;
const SETTINGS = "/api/core/settings";
const PLAYER_SETTINGS = "/api/core/player-settings";
const EMAIL = `${SETTINGS}/email`;
const SESSIONS = "/api/core/sessions";
const SUBMISSIONS = "/api/workshop/submissions";
const REPLY_BOX = /Leave a reply/;

/** Gems for a submission, and a birthday that can still be chosen. */
const PREPARE = `
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $max: { gems: 10 }, $unset: { birthday: 1 } }
	);
`;

// One player writes in all of these tests.
test.describe.configure({ mode: "default" });

async function become({ api, context }: Screen) {
	inDatabase("gems and no birthday", PREPARE, { KEY: PLAYER });
	await signIn(context, PLAYER);
	await clearRewards(api);
}

const unknown = (page: Page) => page.getByText(UNKNOWN).first();

/** Holds the next PATCH below this path until the returned call lets it go. */
async function holdNextPatch(page: Page, path: string): Promise<() => void> {
	const letGo = Promise.withResolvers<void>();
	let held = false;
	await page.route(
		(url) => url.pathname.startsWith(path),
		async (route) => {
			if (!held && route.request().method() === "PATCH") {
				held = true;
				await letGo.promise;
			}
			await route.fallback();
		}
	);
	return letGo.resolve;
}

const patchBelow = (page: Page, path: string) =>
	page.waitForRequest(
		(req) =>
			req.method() === "PATCH" && new URL(req.url()).pathname.startsWith(path)
	);

/** Chooses `name` in a list: a menu on a desktop, a drawer on a phone. */
async function choose(screen: Screen, list: Locator, name: string) {
	const row = screen.page.getByRole("option", { exact: true, name });
	await expect(list).toBeVisible(SLOW);
	await centre(list);
	await pressToOpen(screen, list, row);
	await screen.press(row);
	await expect(row).toBeHidden(SLOW);
}

walk(
	"a ticket and its reply are sent once after a lost answer",
	"user",
	async (screen) => {
		const { api, page } = screen;
		await become(screen);
		const subject = `Blank shop page ${runId()}`;
		await page.goto("/tickets/new");
		await quietNetwork(page, 6000);
		await choose(screen, page.locator("#ticket-category"), "Website Bug");
		await page.locator("#ticket-subject").fill(subject);
		await page.locator("#ticket-message").fill("It is blank after I buy.");
		await loseNextAnswer(page, TICKETS);
		await pressAbove(screen, "Open ticket");
		await expect(unknown(page)).toBeVisible(SLOW);
		await screen.shoot("5325-no-answer");

		// Also after a refresh, which brings back what was typed.
		await page.reload();
		await expect(page.locator("#ticket-subject")).toHaveValue(subject, SLOW);
		await quietNetwork(page, 6000);
		await pressAbove(screen, "Open ticket");
		await page.waitForURL(TICKET_PAGE, SLOW);
		expect(await countMine(api, TICKETS, subject)).toBe(1);

		const number = page.url().split("/").pop();
		const words = `It works again ${runId()}`;
		const box = page.getByRole("textbox", { name: REPLY_BOX });
		await expect(box).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await box.fill(words);
		await loseNextAnswer(page, `${TICKETS}/${number}/replies`);
		await pressAbove(screen, "Post reply");
		await expect(unknown(page)).toBeVisible(SLOW);
		await expect(box).toHaveText(words);
		await pressAbove(screen, "Post reply");
		await expect(box).toHaveText("", SLOW);
		await page.reload();
		const posted = page.locator("main").getByText(words, { exact: true });
		await expect(posted).toHaveCount(1, SLOW);
		await shootAt(screen, posted, "5325-one-reply");
	}
);

const secretOf = async (api: Api) =>
	(await api.get<{ secret: string }>("/api/market/trades/url")).body.secret;

walk(
	"the new trade URL and birthday show when the answer is lost",
	"user",
	async (screen) => {
		const { api, page, press } = screen;
		await become(screen);
		const before = await secretOf(api);
		await page.goto("/settings/privacy");
		const row = page.locator("#setting-titan-trade-url");
		await expect(row.getByText(before)).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await loseNextAnswer(page, `${SETTINGS}/trade-secret`);
		const ask = page.getByRole("alertdialog", {
			name: "Regenerate trade URL?",
		});
		const regenerate = { exact: true, name: "Regenerate" };
		await centre(row);
		await pressToOpen(screen, row.getByRole("button", regenerate), ask);
		await press(ask.getByRole("button", regenerate));
		await expect(unknown(page)).toBeVisible(SLOW);
		await expect(row.getByText(before)).toHaveCount(0, SLOW);
		const after = await secretOf(api);
		expect(after).not.toBe(before);
		await expect(row.getByText(after)).toBeVisible(SLOW);
		await shootAt(screen, row, "5326-new-trade-url");

		await page.goto("/settings/general");
		const card = page.locator("#birthday");
		const month = card.getByRole("combobox", { name: "Birthday month" });
		await expect(month).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await choose(screen, month, "March");
		await choose(
			screen,
			card.getByRole("combobox", { name: "Birthday day" }),
			"14"
		);
		await loseNextAnswer(page, `${SETTINGS}/birthday`, "PUT");
		const save = card.getByRole("button", { name: "Save birthday" });
		await centre(save);
		await press(save);
		await expect(unknown(page)).toBeVisible(SLOW);
		// It is saved: the card offers to remove it, and has nothing to save.
		await expect(
			card.getByRole("button", { name: "Remove birthday" })
		).toBeVisible(SLOW);
		await expect(save).toBeDisabled();
		await shootAt(screen, card, "5326-birthday-saved");
	}
);

walk("what is typed during a save stays", "user", async (screen) => {
	const { api, page, press } = screen;
	await become(screen);
	const [first, second] = [`Desk ${runId()}`, `Kitchen ${runId()}`];
	await page.goto("/settings/sessions");
	const row = page
		.locator("main div.flex-wrap")
		.filter({ has: page.getByText("Current", { exact: true }) })
		.last();
	const name = page.getByLabel("Device nickname");
	await quietNetwork(page, 6000);
	await pressToOpen(
		screen,
		row.getByRole("button", { name: "Rename device" }),
		name
	);
	await name.fill(first);
	const letNameGo = await holdNextPatch(page, SESSIONS);
	const nameSent = patchBelow(page, SESSIONS);
	const save = page.getByRole("button", { exact: true, name: "Save" });
	await press(save);
	await nameSent;
	await name.fill(second);
	letNameGo();
	await expect(page.getByText("Device name saved").first()).toBeVisible(SLOW);
	await expect(name).toHaveValue(second);
	await shootAt(screen, name, "5327-name-stays");
	await press(save);
	await expect(name).toHaveCount(0, SLOW);
	expect(await countMine(api, SESSIONS, second)).toBe(1);
	expect(await countMine(api, SESSIONS, first)).toBe(0);

	await page.goto("/settings/game");
	const options = page.locator("#setting-launchOptions");
	const box = options.getByRole("textbox");
	await expect(box).toBeVisible(SLOW);
	await quietNetwork(page, 6000);
	const typed = `-novid +exec ${runId()}`;
	await box.fill(typed);
	const letTextGo = await holdNextPatch(page, PLAYER_SETTINGS);
	const textSent = patchBelow(page, PLAYER_SETTINGS);
	const answered = page.waitForResponse(
		(res) =>
			res.request().method() === "PATCH" &&
			new URL(res.url()).pathname.startsWith(PLAYER_SETTINGS)
	);
	const saveText = options.getByRole("button", { exact: true, name: "Save" });
	await centre(box);
	await press(saveText);
	await textSent;
	await box.fill(`${typed} -console`);
	letTextGo();
	expect((await answered).ok()).toBe(true);
	await quietNetwork(page, 6000);
	await expect(box).toHaveValue(`${typed} -console`);
	await expect(saveText).toBeEnabled();
	await shootAt(screen, options, "5327-text-stays");
});

walk("a pasted email code keeps its last digit", "user", async (screen) => {
	const { api, page } = screen;
	await become(screen);
	// No mail is sent from a test: only the card is told that a code is out.
	const status = (await api.get<EmailStatus>(EMAIL)).body;
	await page.route(
		(url) => url.pathname === EMAIL,
		(route) =>
			route.fulfill({
				json: {
					...status,
					address: "scout@example.com",
					codePending: true,
					sendingEnabled: true,
					verified: false,
				},
			})
	);
	await page.goto("/settings/general");
	const code = page.locator("#email-code");
	await expect(code).toBeVisible(SLOW);
	await quietNetwork(page, 6000);
	await centre(code);
	await code.focus();
	await page.keyboard.insertText(" 123 456");
	await expect(code).toHaveValue("123456");
	await expect(
		page
			.locator("form")
			.filter({ has: code })
			.getByRole("button", { exact: true, name: "Confirm" })
	).toBeEnabled();
	await shootAt(screen, code, "5328-whole-code");
});

walk(
	"one edit of a submission is one line of its changelog",
	"user",
	async (screen) => {
		const { api, page } = screen;
		await become(screen);
		const change = `New spawn room ${runId()}`;
		const { id } = await write<{ id: string }>(api, "POST", SUBMISSIONS, {
			creator: true,
			description: "A small map for a full team.",
			title: `Harbour ${runId()}`,
			type: "Map",
		});
		await page.goto(`/workshop/${id}/edit`);
		const title = page.locator("#ws-ctitle");
		await expect(title).toBeVisible(SLOW);
		await quietNetwork(page, 6000);
		await title.fill(change);
		await loseNextAnswer(page, `${SUBMISSIONS}/${id}`, "PATCH");
		await pressAbove(screen, "Save changes");
		await expect(unknown(page)).toBeVisible(SLOW);
		await pressAbove(screen, "Save changes");
		await expect(page).toHaveURL(new RegExp(`/workshop/${id}$`), SLOW);
		const line = page.locator("main").getByText(change).first();
		await expect(line).toBeVisible(SLOW);
		await shootAt(screen, line, "5329-one-line");
		const saved = await api.get<{ changelogs: { title: string }[] }>(
			`${SUBMISSIONS}/${id}`
		);
		expect(
			saved.body.changelogs.filter((entry) => entry.title === change)
		).toHaveLength(1);
	}
);
