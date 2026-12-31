// What is typed in a long form is still there after a refresh, after Back and
// after signing in again, and another account in the same tab does not see it
// (#3395, #3396, #3397, #3399, #4764, #5082, #5318). The two ban appeals
// (#3394) are in the ban and the trade-trust suites. Nothing is sent.
import { readFileSync } from "node:fs";

import {
	type BrowserContext,
	expect,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import { ROLE_USERS, type SessionRole, storageStateFor } from "../env";
import { quietNetwork } from "../quiet-network";
import { inDatabase } from "../two-step/kit";
import { clickUntil, openSession, runId } from "./helpers";

const DESKTOP = { height: 900, width: 1440 };
const PHONE = { height: 844, width: 390 };

interface KeptForm {
	/** Selector of each field, and what is typed in it. */
	fields: Record<string, string>;
	/** What the key of the draft starts with. */
	key: string;
	name: string;
	/** Opens the form when it is not on the page yet. */
	open?: (page: Page) => Promise<void>;
	path: string;
	/** Gives the two players what the page asks for. */
	prepare?: (role: SessionRole) => void;
	roles: readonly [SessionRole, SessionRole];
}

const MAKE_WRITER = `
	await db.BlogWriterModel.updateOne(
		{ userId: user._id },
		{ $setOnInsert: { steamId: user.steamId } },
		{ upsert: true }
	);
`;

/** Only a community writer has the page of blog drafts (#232). */
const makeWriter = (role: SessionRole) => {
	inDatabase("make a writer", MAKE_WRITER, { KEY: ROLE_USERS[role] });
};

async function openGuildDialog(page: Page) {
	await clickUntil(
		page.getByRole("button", { name: "Create guild" }).first(),
		page.locator("#guild-name")
	);
}

async function openGiveawayDialog(page: Page) {
	await clickUntil(
		page.getByRole("button", { name: "New giveaway" }),
		page.locator("#ga-title")
	);
}

const word = runId();
const FORMS: readonly KeptForm[] = [
	{
		fields: { "#ws-title": `Kept submission ${word}` },
		key: "titan:workshop-draft:",
		name: "a workshop submission (#3395)",
		path: "/workshop/new",
		roles: ["user", "user2"],
	},
	{
		fields: {
			"#collection-description": `Kept text ${word}`,
			"#collection-title": `Kept collection ${word}`,
		},
		key: "titan:collection-draft:",
		name: "a workshop collection (#3395)",
		path: "/workshop/collections/new",
		roles: ["user", "user2"],
	},
	{
		fields: {
			'main [id$="-has-gems"]': "3",
			'main [id$="-notes"]': `Kept notes ${word}`,
		},
		key: "titan:trade-post:",
		name: "a trade post (#3396)",
		path: "/market/posts/new",
		roles: ["user", "user2"],
	},
	{
		fields: {
			"#link": `https://example.com/${word}`,
			"#title": `Kept event ${word}`,
		},
		key: "titan:event-draft:",
		name: "a new event (#3397)",
		path: "/events/new",
		roles: ["user", "user2"],
	},
	{
		fields: {
			"#guild-description": `Kept guild text ${word}`,
			"#guild-name": `Kept ${word}`,
			"#guild-tag": "KEPT",
		},
		key: "titan:guild-draft:",
		name: "a new guild (#3399)",
		open: openGuildDialog,
		path: "/guilds/discover",
		// Neither of the two is in a guild.
		roles: ["mod", "modNew"],
	},
	{
		fields: { "#balance-reason": `Kept reason ${word}` },
		key: "titan:balance-suggestion:",
		name: "a balance suggestion (#4762)",
		path: "/workshop/balance/new?weapon=tf_weapon_bat",
		roles: ["mod", "modNew"],
	},
	{
		fields: {
			"#content": `Kept post text ${word}`,
			"#title": `Kept post ${word}`,
		},
		key: "titan:blog-draft:",
		name: "a writer's blog post (#4764)",
		path: "/blog/drafts/new",
		prepare: makeWriter,
		roles: ["mod", "modNew"],
	},
	{
		fields: {
			"#ga-message": `Kept giveaway text ${word}`,
			"#ga-title": `Kept giveaway ${word}`,
		},
		key: "titan:giveaway-draft:",
		name: "a new giveaway (#5318)",
		open: openGiveawayDialog,
		path: "/arcade/giveaways",
		roles: ["user", "user2"],
	},
];

/** The same tab, now signed in as another player. */
async function signInAs(context: BrowserContext, role: SessionRole) {
	const { cookies } = JSON.parse(readFileSync(storageStateFor(role), "utf8"));
	await context.clearCookies();
	await context.addCookies(cookies);
}

const savedText = (page: Page, key: string) =>
	page.evaluate(
		(start) =>
			Object.keys(sessionStorage)
				.filter((name) => name.startsWith(start))
				.map((name) => sessionStorage.getItem(name) ?? "")
				.join("\n"),
		key
	);

async function look(page: Page, info: TestInfo, field: string, name: string) {
	await page
		.locator(field)
		.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await page.waitForTimeout(400);
	await page.screenshot({
		animations: "disabled",
		path: info.outputPath(`${name}.png`),
	});
}

for (const { fields, key, name, open, path, prepare, roles } of FORMS) {
	const typed = Object.entries(fields);
	const [firstField = ""] = Object.keys(fields);
	test(`kept forms: ${name} outlives a refresh, Back and a new sign-in`, async ({
		browser,
	}, info) => {
		test.setTimeout(150_000);
		const [owner, other] = roles;
		for (const role of roles) {
			prepare?.(role);
		}
		const { context, page } = await openSession(browser, owner);
		await page.setViewportSize(DESKTOP);
		// "Leave site?", which some forms ask on a refresh: yes.
		page.on("dialog", (dialog) => dialog.accept());

		const show = async (go: () => Promise<unknown>) => {
			await go();
			await quietNetwork(page, 6000);
			await open?.(page);
		};
		const holds = async (when: string, value: (text: string) => string) => {
			for (const [field, text] of typed) {
				const box = page.locator(field);
				// The editor with bold and links is no input: its text counts.
				const isInput = await box.evaluate((el) => "value" in el);
				const check = expect(box, `${field} ${when}`);
				await (isInput
					? check.toHaveValue(value(text), { timeout: 20_000 })
					: check.toHaveText(value(text), { timeout: 20_000 }));
			}
		};
		const itsText = (text: string) => text;

		await show(() => page.goto(path));
		for (const [field, text] of typed) {
			await page.locator(field).fill(text);
		}
		await expect
			.poll(async () => {
				const saved = await savedText(page, key);
				return typed.every(([, text]) => saved.includes(text));
			})
			.toBe(true);

		await show(() => page.reload());
		await holds("after a refresh", itsText);
		await look(page, info, firstField, "refresh-1440");

		await page.goto("/rules");
		await show(() => page.goBack());
		await holds("after Back", itsText);

		// Another account in the same tab starts with an empty form.
		await signInAs(context, other);
		await show(() => page.goto(path));
		await holds("for another account", () => "");

		await signInAs(context, owner);
		await page.setViewportSize(PHONE);
		await show(() => page.goto(path));
		await holds("after signing in again", itsText);
		await look(page, info, firstField, "signed-in-again-390");
		await context.close();
	});
}

const formOf = (page: Page, field: string) =>
	page.locator("form").filter({ has: page.locator(field) });

/** Types in `field` of an edit form, and finds it there after a refresh. */
async function outlivesRefresh(
	page: Page,
	{ field, key, path }: { field: string; key: string; path: string }
) {
	const text = `Kept edit ${runId()}`;
	await page.goto(path);
	await quietNetwork(page, 6000);
	await page.locator(field).fill(text);
	await expect.poll(() => savedText(page, key)).toContain(text);
	await page.reload();
	await expect(page.locator(field)).toHaveValue(text, { timeout: 20_000 });
}

test("kept forms: the edit of a forum thread outlives a refresh, Cancel drops it (#4760)", async ({
	browser,
}) => {
	test.setTimeout(90_000);
	const { api, page } = await openSession(browser, "mod");
	const made = await api.send<{ id: string }>("POST", "/api/forum/threads", {
		message: "Which map should the next cup start with?",
		tagIds: [],
		title: `Cup map ${runId()}`,
	});
	expect(made.status).toBe(201);
	const key = "titan:thread-edit:";
	const thread = `/forum/thread/${made.body.id}`;
	// Cancel goes back to where the edit was opened.
	await page.goto(thread);
	await outlivesRefresh(page, {
		field: "#thread-title",
		key,
		path: `${thread}/edit`,
	});
	await formOf(page, "#thread-title")
		.getByRole("button", { exact: true, name: "Cancel" })
		.click();
	await expect(page).not.toHaveURL(/\/edit$/);
	await expect.poll(() => savedText(page, key)).toBe("");
});

test("kept forms: the text of a profile outlives a refresh, Reset drops it (#4763)", async ({
	browser,
}) => {
	test.setTimeout(90_000);
	const { page } = await openSession(browser, "mod");
	const key = "titan:profile-draft:";
	await outlivesRefresh(page, {
		field: "#status",
		key,
		path: "/settings/general",
	});
	await formOf(page, "#status")
		.getByRole("button", { exact: true, name: "Reset" })
		.click();
	await expect.poll(() => savedText(page, key)).toBe("");
});

test("kept forms: a saved blog draft keeps what is typed over it, never over a newer version (#4764)", async ({
	browser,
}) => {
	test.setTimeout(150_000);
	makeWriter("mod");
	const { api, page } = await openSession(browser, "mod");
	page.on("dialog", (dialog) => dialog.accept());
	const DRAFTS = "/api/social/blog-drafts";
	const text = { content: "Two medics, one plan.", title: `Wave ${runId()}` };
	const made = await api.send<{ id: string }>("POST", DRAFTS, text);
	expect(made.status).toBe(201);
	const { id } = made.body;
	const key = "titan:blog-draft:";
	const title = page.locator("#title");
	const kept = { timeout: 20_000 };
	const type = async (value: string) => {
		await title.fill(value);
		await expect.poll(() => savedText(page, key)).toContain(value);
	};

	await page.goto(`/blog/drafts/${id}`);
	await quietNetwork(page, 6000);
	await expect(title).toHaveValue(text.title);

	// Back inside the site, where the browser asks nothing.
	const typed = `${text.title} typed`;
	await type(typed);
	await page.evaluate(() => {
		const { next } = window as unknown as {
			next: { router: { push: (href: string) => void } };
		};
		next.router.push("/rules");
	});
	await page.waitForURL("**/rules");
	await expect(title).toHaveCount(0);
	await page.goBack();
	await expect(title).toHaveValue(typed, kept);

	// Saved with a space at the end, which the server cuts off: what is typed
	// after that is still there after a refresh.
	const saved = `${text.title} saved`;
	await quietNetwork(page, 6000);
	await title.fill(`${saved} `);
	await page.getByRole("button", { exact: true, name: "Save draft" }).click();
	await expect(title).toHaveValue(saved, kept);
	const after = `${saved} and more`;
	await type(after);
	await page.reload();
	await expect(title).toHaveValue(after, kept);

	// Saved somewhere else since: that version shows, and the kept text goes.
	const newer = `${text.title} newer`;
	const patched = await api.send("PATCH", `${DRAFTS}/${id}`, {
		...text,
		title: newer,
	});
	expect(patched.status).toBe(200);
	await page.reload();
	await expect(title).toHaveValue(newer, kept);
	await expect.poll(() => savedText(page, key)).toBe("");
	await expect(title).toHaveValue(newer);
	await api.send("DELETE", `${DRAFTS}/${id}`);
});

test("kept forms: what is typed during the first save of a blog post is still there after it (#5082)", async ({
	browser,
}) => {
	test.setTimeout(90_000);
	makeWriter("mod");
	const { api, page } = await openSession(browser, "mod");
	const DRAFTS = "/api/social/blog-drafts";
	const title = page.locator("#title");
	const first = `First save ${runId()}`;
	const typed = `${first} and more`;

	await page.goto("/blog/drafts/new");
	await quietNetwork(page, 6000);
	await title.fill(first);
	await page.locator("#content").fill("Two medics, one plan.");

	// The save takes as long as the writer needs to type on.
	const slow = Promise.withResolvers<void>();
	await page.route(`**${DRAFTS}`, async (route) => {
		if (route.request().method() === "POST") {
			await slow.promise;
		}
		await route.continue();
	});
	const sent = page.waitForRequest(
		(request) => request.method() === "POST" && request.url().endsWith(DRAFTS)
	);
	await page.getByRole("button", { exact: true, name: "Save draft" }).click();
	expect((await sent).postDataJSON()).toMatchObject({ title: first });
	await title.fill(typed);
	slow.resolve();

	await page.waitForURL(/\/blog\/drafts\/(?!new)[^/]+$/);
	await expect(page.getByRole("button", { name: "Delete" })).toBeVisible();
	await expect(title).toHaveValue(typed, { timeout: 20_000 });
	// Only the text of the first save is on the server; the rest is not lost.
	await page.reload();
	await expect(title).toHaveValue(typed, { timeout: 20_000 });
	const id = new URL(page.url()).pathname.split("/").pop();
	await api.send("DELETE", `${DRAFTS}/${id}`);
});
