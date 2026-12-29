// What is typed in a long form is still there after a refresh, after Back and
// after signing in again, and another account in the same tab does not see it
// (#3395, #3396, #3397, #3399). The two ban appeals (#3394) are in the ban and the
// trade-trust suites. Nothing is sent.
import { readFileSync } from "node:fs";

import {
	type BrowserContext,
	expect,
	type Page,
	type TestInfo,
	test,
} from "@playwright/test";

import { type SessionRole, storageStateFor } from "../env";
import { quietNetwork } from "../quiet-network";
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
	roles: readonly [SessionRole, SessionRole];
}

async function openGuildDialog(page: Page) {
	await clickUntil(
		page.getByRole("button", { name: "Create guild" }).first(),
		page.locator("#guild-name")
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

for (const { fields, key, name, open, path, roles } of FORMS) {
	const typed = Object.entries(fields);
	const [firstField = ""] = Object.keys(fields);
	test(`kept forms: ${name} outlives a refresh, Back and a new sign-in`, async ({
		browser,
	}, info) => {
		test.setTimeout(150_000);
		const [owner, other] = roles;
		const { context, page } = await openSession(browser, owner);
		await page.setViewportSize(DESKTOP);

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
