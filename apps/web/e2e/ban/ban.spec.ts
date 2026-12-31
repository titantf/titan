// The ban lockout (#835), as a banned demo player sees it, on a desktop and on
// a phone: staff ban a player who is signed in, every page of that open
// session turns into the ban page, the appeal goes out, the staff ask and the
// player answers, somebody else's appeal stays closed to them (#1629), and the
// lifted ban opens the site again without a new sign-in. Pictures in dark and
// light. It leaves demo players with a ban record, so it runs alone and is no
// part of a full run.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { BASE_URL, ROLE_USERS, SCREENSHOT_DIR } from "../env";
import { forceTheme, routeDemoCdn } from "../fixtures";
import { type Api, me, openSession } from "../flows/helpers";
import { quietNetwork } from "../quiet-network";
import { loadSeedIds } from "../routes";
import { loseNextAnswer, UNKNOWN } from "../social-proof/lost-answer";

const SHOTS = join(SCREENSHOT_DIR, "ban");
const WALKS = [
	{
		name: "desktop",
		role: "user",
		size: { height: 900, width: 1440 },
		stranger: "u08",
	},
	{
		name: "phone",
		role: "user2",
		size: { height: 844, width: 390 },
		stranger: "u09",
	},
] as const;
const REASON = "Wallhack, seen by two staff members";
const APPEAL =
	"I was spectating the whole round and called what I saw. Please check the demo.";
const QUESTION = "Which round was it? Please send the time in the demo.";
const REPLY = "Round four, from about 12:30 to 14:00.";
const SECOND_REPLY = "I can also send the demo of that evening.";
const NEXT_REPLY = "One more thing: my friend watched the round with me.";
const REPLIES = "/api/core/bans/appeal/replies";
const STRANGER_APPEAL =
	"My brother played on this account that evening, I was not at home.";
const TITLE = "You are banned from this website";
const APPEAL_TITLE = /^Your appeal #\d+$/;
const BANNED_URL = /\/banned$/;
/** Pages a banned player tries: each one has to end on the ban page. */
const PAGES = [
	"/",
	"/inventory",
	"/market",
	"/collection",
	"/servers",
	"/settings",
];
/** What the API refuses while the ban lasts. */
const REFUSED = [
	"/api/core/sessions",
	"/api/core/notifications",
	"/api/inventory/chests",
	"/api/support/tickets",
];

/** The answers of the routes above, as "status code". */
async function answers(api: Api): Promise<string[]> {
	const all = await Promise.all(
		REFUSED.map((path) => api.get<{ error?: { code?: string } } | null>(path))
	);
	return all.map(({ body, status }) =>
		status === 200 ? "200" : `${status} ${body?.error?.code}`
	);
}

function personOf(key: string) {
	const person = loadSeedIds().people.find((one) => one.key === key);
	if (!person) {
		throw new Error(`the demo player ${key} is missing`);
	}
	return person;
}

/** The page once more in light, in a tab of its own: the first keeps dark. */
async function shootLight(
	page: Page,
	file: string,
	see: (tab: Page) => Locator
) {
	const tab = await page.context().newPage();
	await routeDemoCdn(tab);
	const size = page.viewportSize();
	if (size) {
		await tab.setViewportSize(size);
	}
	await forceTheme(tab, "light");
	await tab.goto(page.url());
	await expect(tab.locator("html")).toHaveClass(/\blight\b/);
	await see(tab).scrollIntoViewIfNeeded({ timeout: 30_000 });
	await tab.waitForTimeout(600);
	await tab.screenshot({ animations: "disabled", path: join(SHOTS, file) });
	await tab.close();
}

/** Bans another demo player and adds their appeal; answers its number. */
async function appealOfSomebodyElse(staff: Api, id: string, steamId: string) {
	const ban = await staff.send("POST", `/api/admin/users/${id}/ban`, {
		expiresInDays: 3,
		reason: REASON,
	});
	expect(ban.status, JSON.stringify(ban.body)).toBe(200);
	const added = await staff.send<{ number: number }>(
		"POST",
		"/api/admin/ban-appeals",
		{ message: STRANGER_APPEAL, steamId }
	);
	expect(added.status, JSON.stringify(added.body)).toBe(201);
	return added.body.number;
}

/** Types in a box, and finds the text again after a refresh (#3394). */
async function fillKept(page: Page, label: string, text: string) {
	const box = page.getByLabel(label);
	await quietNetwork(page, 6000);
	await box.fill(text);
	await expect
		.poll(() =>
			page.evaluate(
				(part) =>
					Object.values({ ...sessionStorage }).some((one) =>
						one.includes(part)
					),
				text
			)
		)
		.toBe(true);
	await page.reload();
	await expect(box).toHaveValue(text, { timeout: 30_000 });
}

/** Holds the next reply on its way; answers how to let it go. */
async function holdNextReply(page: Page): Promise<() => void> {
	const letGo = Promise.withResolvers<void>();
	let held = false;
	await page.route(
		(url) => url.pathname === REPLIES,
		async (route) => {
			if (!held) {
				held = true;
				await letGo.promise;
			}
			await route.fallback();
		}
	);
	return letGo.resolve;
}

const same = (text: string) => REFUSED.map(() => text);

test.beforeAll(() => {
	mkdirSync(SHOTS, { recursive: true });
});

test.describe.configure({ mode: "default" });

for (const { name, role, size, stranger } of WALKS) {
	test(`a ban locks an open session until it is lifted (#835, ${name})`, async ({
		browser,
	}) => {
		test.setTimeout(300_000);
		if (name !== WALKS[0].name) {
			// One address may read an appeal 30 times a minute, and both walks
			// come from the same one: the second waits for a minute of its own.
			await new Promise((resolve) => setTimeout(resolve, 60_000));
		}
		// Nothing here may ever touch a real player: a local site, a seeded one.
		expect(["127.0.0.1", "localhost"]).toContain(new URL(BASE_URL).hostname);
		const player = personOf(ROLE_USERS[role]);
		const other = personOf(stranger);
		const touch = size.width < 768;
		const staff = await openSession(browser, "mod");
		const { api, context, page } = await openSession(browser, role, { touch });
		const press = (on: Locator) => (touch ? on.tap() : on.click());
		const shoot = async (step: string) => {
			await page.waitForTimeout(600);
			await page.screenshot({
				animations: "disabled",
				path: join(SHOTS, `${step}-${name}.png`),
			});
		};
		await page.setViewportSize(size);
		await staff.page.setViewportSize(size);
		await forceTheme(page, "dark");
		expect((await me(api)).profile.steamId).toBe(player.steamId);
		expect(await answers(api)).toEqual(same("200"));

		// 1. The player has a page open when staff ban them.
		await page.goto("/inventory");
		await expect(page).toHaveURL(/\/inventory/);
		const ban = await staff.api.send(
			"POST",
			`/api/admin/users/${player.id}/ban`,
			{ expiresInDays: 3, reason: REASON }
		);
		expect(ban.status, JSON.stringify(ban.body)).toBe(200);

		// 2. The session stays, and the API refuses it (answers are kept 10 s).
		await expect
			.poll(() => answers(api), { timeout: 30_000 })
			.toEqual(same("403 BANNED"));

		// 3. Every page ends on the ban page, with the reason and the end.
		const title = page.getByRole("heading", { name: TITLE });
		for (const path of PAGES) {
			// The open page moves to the ban page by itself, also halfway a goto.
			await page.goto(path).catch(() => null);
			await expect(page, path).toHaveURL(BANNED_URL, { timeout: 30_000 });
			await expect(title, path).toBeVisible();
		}
		await expect(page.getByText(REASON)).toBeVisible();
		await expect(page.getByText("Expires")).toBeVisible();
		await shoot("01-banned");
		await shootLight(page, `01-banned-${name}-light.png`, (tab) =>
			tab.getByRole("heading", { name: TITLE })
		);

		// 4. The rules stay open.
		await page.goto("/rules");
		await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
		await expect(page).toHaveURL(/\/rules$/);
		await shoot("02-rules-stay-open");

		// 5. The appeal, written on the ban page.
		await page.goto("/banned");
		await fillKept(page, "Appeal this ban", APPEAL);
		await shoot("03-appeal-form");
		await press(page.getByRole("button", { name: "Send appeal" }));
		const sent = page.getByRole("heading", { name: APPEAL_TITLE });
		await expect(sent).toBeVisible({ timeout: 30_000 });
		await expect(page.getByText(APPEAL)).toBeVisible();
		await sent.scrollIntoViewIfNeeded();
		await shoot("04-appeal-sent");
		const number = (await sent.textContent())?.split("#").at(1);

		// 6. Staff ask something, and the player answers on their own appeal.
		const asked = await staff.api.send(
			"POST",
			`/api/admin/ban-appeals/${number}/replies`,
			{ message: QUESTION }
		);
		expect(asked.status, JSON.stringify(asked.body)).toBe(201);
		await page.goto(`/banned/${number}`);
		await expect(page.getByText(QUESTION)).toBeVisible({ timeout: 30_000 });
		await fillKept(page, "Reply to staff", REPLY);
		await shoot("05-reply-kept-after-a-refresh");
		// The first answer is lost: once more sends the same reply (#5332).
		await loseNextAnswer(page, REPLIES);
		await press(page.getByRole("button", { name: "Send reply" }));
		await expect(page.getByText(UNKNOWN).first()).toBeVisible({
			timeout: 30_000,
		});
		await press(page.getByRole("button", { name: "Send reply" }));
		// The box empties, and the answer stands in the conversation, once.
		await expect(page.getByLabel("Reply to staff")).toHaveValue("", {
			timeout: 30_000,
		});
		const answered = page.getByRole("listitem").filter({ hasText: REPLY });
		await expect(answered).toHaveCount(1, { timeout: 30_000 });
		await answered.scrollIntoViewIfNeeded();
		await shoot("05-player-answered");
		await shootLight(page, `05-player-answered-${name}-light.png`, (tab) =>
			tab.getByRole("listitem").filter({ hasText: REPLY })
		);

		// What is typed while a reply is on its way stays in the box (#5332).
		const box = page.getByLabel("Reply to staff");
		await box.fill(SECOND_REPLY);
		const letGo = await holdNextReply(page);
		const onItsWay = page.waitForRequest(
			(req) => new URL(req.url()).pathname === REPLIES
		);
		await press(page.getByRole("button", { name: "Send reply" }));
		await onItsWay;
		await box.fill(NEXT_REPLY);
		letGo();
		await expect(
			page.getByRole("listitem").filter({ hasText: SECOND_REPLY })
		).toHaveCount(1, { timeout: 30_000 });
		await expect(box).toHaveValue(NEXT_REPLY);
		await shoot("05-typed-text-stays");

		// 7. Somebody else's appeal: not to be read, and not to be answered.
		const foreign = await appealOfSomebodyElse(
			staff.api,
			other.id,
			other.steamId
		);
		const read = await api.get<{ appeal: unknown }>(
			`/api/core/bans/appeal?number=${foreign}`
		);
		expect(read.status).toBe(200);
		expect(read.body.appeal).toBeNull();
		expect(JSON.stringify(read.body)).not.toContain(STRANGER_APPEAL);
		const refused = await api.send("POST", "/api/core/bans/appeal/replies", {
			message: REPLY,
			number: foreign,
		});
		expect(refused.status, JSON.stringify(refused.body)).toBe(404);
		await page.goto(`/banned/${foreign}`);
		await expect(title).toBeVisible();
		await expect(page.getByText(`Appeal #${number}`)).toBeVisible();
		await expect(page.getByText(STRANGER_APPEAL)).toBeHidden();
		await expect(page.getByLabel("Reply to staff")).toBeHidden();
		await shoot("06-somebody-elses-appeal");

		// 8. The staff see it whole in the list, with the decision in place.
		await forceTheme(staff.page, "dark");
		await staff.page.goto("/admin/ban-appeals");
		const card = staff.page
			.getByRole("listitem")
			.filter({ has: staff.page.locator(`h2 a[href$="/${number}"]`) });
		await card.scrollIntoViewIfNeeded({ timeout: 30_000 });
		await expect(card.getByText(APPEAL)).toBeVisible({ timeout: 30_000 });
		await expect(card.getByText(REASON).first()).toBeVisible();
		for (const answer of ["Accept", "Shorten", "Deny"]) {
			await expect(
				card.getByRole("button", { exact: true, name: answer })
			).toBeVisible();
		}
		await staff.page.waitForTimeout(600);
		await staff.page.screenshot({
			animations: "disabled",
			path: join(SHOTS, `07-staff-list-${name}.png`),
		});
		await shootLight(staff.page, `07-staff-list-${name}-light.png`, (tab) =>
			tab
				.getByRole("listitem")
				.filter({ has: tab.locator(`h2 a[href$="/${number}"]`) })
		);
		// Links lead to its own page, with the whole conversation.
		await staff.page.goto(`/admin/ban-appeals/${number}`);
		await expect(staff.page.getByText(APPEAL).first()).toBeVisible();
		await expect(staff.page.getByText(REPLY).first()).toBeVisible();
		await staff.page.waitForTimeout(600);
		await staff.page.screenshot({
			animations: "disabled",
			path: join(SHOTS, `08-staff-see-the-appeal-${name}.png`),
		});
		await shootLight(
			staff.page,
			`08-staff-see-the-appeal-${name}-light.png`,
			(tab) => tab.getByText(APPEAL).first()
		);

		// Closed while the player still has the reply box: sending shows the
		// appeal as decided, without the box (#5332).
		await page.goto(`/banned/${number}`);
		await expect(box).toHaveValue(NEXT_REPLY, { timeout: 30_000 });
		const root = await openSession(browser, "root");
		const denied = await root.api.send(
			"POST",
			`/api/admin/ban-appeals/${number}/decide`,
			{ outcome: "denied", reason: "The demo shows it clearly" }
		);
		expect(denied.status, JSON.stringify(denied.body)).toBe(200);
		await root.context.close();
		await press(page.getByRole("button", { name: "Send reply" }));
		await expect(box).toBeHidden({ timeout: 30_000 });
		await expect(page.getByText("You can still read it here.")).toBeVisible();
		await expect(
			page.getByRole("listitem").filter({ hasText: NEXT_REPLY })
		).toHaveCount(0);
		await shoot("09-closed-in-the-meantime");

		// 9. The ban is lifted: the same session works again, no new sign-in.
		const lift = await staff.api.send<{ pending: boolean }>(
			"POST",
			`/api/admin/users/${player.id}/unban`,
			{ reason: "The demo shows no wallhack" }
		);
		expect(lift.status, JSON.stringify(lift.body)).toBe(200);
		expect(lift.body.pending).toBe(false);
		await expect
			.poll(() => answers(api), { timeout: 30_000 })
			.toEqual(same("200"));
		await page.goto("/inventory");
		await expect(page).toHaveURL(/\/inventory/);
		await expect(title).toBeHidden();
		await shoot("09-open-again");

		const freed = await staff.api.send(
			"POST",
			`/api/admin/users/${other.id}/unban`,
			{ reason: "It was somebody else" }
		);
		expect(freed.status, JSON.stringify(freed.body)).toBe(200);

		await context.close();
		await staff.context.close();
	});
}
