// "Edit" on a post (#1574): the composer it was written in, over the page.
import { expect, test } from "@playwright/test";

import { type Api, openSession, runId } from "./helpers";

const SIZES = [
	{ height: 900, width: 1440 },
	{ height: 844, width: 390 },
] as const;

interface PostAnswer {
	post: { editedAt: string | null; id: string; message: string };
}

const write = async (api: Api, content: string) => {
	const made = await api.send<PostAnswer>("POST", "/api/social/posts", {
		content,
	});
	expect(made.status).toBeLessThan(300);
	return made.body.post.id;
};
const read = async (api: Api, id: string) =>
	(await api.get<PostAnswer>(`/api/social/posts/${id}`)).body.post;

test("saved without a change, a post stays exactly as it was", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const text = `*Odd* spacing ${runId()}\n\n\n- one\n* two`;
	const id = await write(api, text);
	const before = await read(api, id);
	await page.goto(`/activity/${id}?edit=1`);
	const dialog = page.getByRole("dialog", { name: "Edit post" });
	await expect(dialog.getByRole("textbox").first()).toContainText("spacing");
	await dialog.getByRole("button", { exact: true, name: "Save" }).click();
	await expect(dialog).toBeHidden();
	await expect(page).toHaveURL(new RegExp(`/activity/${id}$`, "u"));
	const after = await read(api, id);
	expect(after.message).toBe(before.message);
	expect(after.editedAt).toBe(before.editedAt);
});

for (const size of SIZES) {
	test(`an edit from the menu shows in place, and closing asks first (${size.width})`, async ({
		browser,
	}) => {
		const { api, page } = await openSession(browser, "user");
		await page.setViewportSize(size);
		const text = `Before ${runId()}`;
		const id = await write(api, text);
		await page.goto(`/activity/${id}`);
		const card = page.locator(`#post-${id}`);
		const edit = page.getByText("Edit", { exact: true });
		await expect(async () => {
			if (!(await edit.isVisible())) {
				await card.getByRole("button", { name: "Post actions" }).click();
			}
			await expect(edit).toBeVisible({ timeout: 3000 });
		}).toPass({ timeout: 20_000 });
		await edit.click();
		const dialog = page.getByRole("dialog", { name: "Edit post" });
		const box = dialog.getByRole("textbox").first();
		await expect(box).toContainText(text);
		await box.click();
		await page.keyboard.press("ControlOrMeta+End");
		await page.keyboard.type(" and after");

		// Closing with changes asks; saying no keeps them.
		await dialog.getByRole("button", { name: "Cancel" }).click();
		const ask = page.getByRole("alertdialog", {
			name: "Discard your changes?",
		});
		await expect(ask).toBeVisible();
		await ask.getByRole("button", { name: "Cancel" }).click();
		await expect(box).toContainText(`${text} and after`);

		await dialog.getByRole("button", { exact: true, name: "Save" }).click();
		await expect(dialog).toBeHidden();
		await expect(card).toContainText(`${text} and after`);
		expect((await read(api, id)).message).toBe(`${text} and after`);
	});
}

test("a comment is edited in the box it was written in", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const id = await write(api, `A post to answer ${runId()}`);
	const text = `First words ${runId()}`;
	const made = await api.send("POST", `/api/social/posts/${id}/comments`, {
		content: text,
	});
	expect(made.status).toBeLessThan(300);
	await page.goto(`/activity/${id}`);
	const edit = page.getByText("Edit", { exact: true });
	await expect(async () => {
		if (!(await edit.isVisible())) {
			await page.getByRole("button", { name: "Comment actions" }).click();
		}
		await expect(edit).toBeVisible({ timeout: 3000 });
	}).toPass({ timeout: 20_000 });
	await edit.click();
	const dialog = page.getByRole("dialog", { name: "Edit comment" });
	const box = dialog.getByRole("textbox").first();
	await expect(box).toContainText(text);
	await box.click();
	await page.keyboard.press("ControlOrMeta+End");
	await page.keyboard.type(" and more");

	// Closing with changes asks first; saying no keeps them.
	await dialog.getByRole("button", { name: "Cancel" }).click();
	const ask = page.getByRole("alertdialog", { name: "Discard your changes?" });
	await ask.getByRole("button", { name: "Cancel" }).click();
	await expect(box).toContainText(`${text} and more`);
	await dialog.getByRole("button", { exact: true, name: "Save" }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByText(`${text} and more`)).toBeVisible();
});
