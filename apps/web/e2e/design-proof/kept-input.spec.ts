// Two faults of the search #6419, on a phone and a desktop, light and dark: a
// note on a wished item stays when saving it fails (#6479), and a player whose
// Titan+ ended can take their banner and profile URL off (#6478).
import { expect, test } from "@playwright/test";

import { DEMO_CDN } from "../env";
import { runId } from "../flows/helpers";
import { DESKTOP, PHONE, shoot } from "../new-marks/kit";
import { SLOW, write } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { dialogWith } from "./kit";
import { LONG, player, rowOf, savedNote, WISHLIST, wish } from "./wishlist-kit";

/** A demo player of no other walk here. */
const PLAYER = "u35";
const SETTINGS = "/api/core/settings";
const NOTE = "Any level is fine, for my Spy.";
/** Titan+ for so many days from now; before now it has ended. */
const SET_PLUS = `
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $set: { plusUntil: new Date(Date.now() + Number(process.env.DAYS) * 86_400_000) } }
	);
`;

// Both tests are the same player.
test.describe.configure({ mode: "default" });

test("a wishlist note stays when saving it fails (#6479)", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const own = await player(browser, PLAYER);
	const { api, page } = own;
	const [id] = (await wish(own, ["Earbuds", "Spellbook"])) as [string, string];
	await page.goto(own.list);
	await rowOf(page, id)
		.getByRole("button", { name: "Note on Earbuds" })
		.click(SLOW);
	const dialog = dialogWith(page, "Earbuds");
	const field = dialog.getByLabel("Note", { exact: true });
	const save = dialog.getByRole("button", { name: "Save note" });
	await field.fill(NOTE);

	// The connection drops for this one request.
	const address = `**${WISHLIST}/items/${id}`;
	await page.route(address, (route) =>
		route.request().method() === "PATCH"
			? route.abort("internetdisconnected")
			: route.fallback()
	);
	const failed = page.waitForEvent(
		"requestfailed",
		(request) => request.method() === "PATCH"
	);
	await save.click();
	await failed;
	await expect(save).toBeEnabled(SLOW);
	await expect(field).toHaveValue(NOTE);
	await shoot(page, "6479-note-kept", [PHONE, DESKTOP], {
		suite: "design-proof",
	});
	expect((await savedNote(api, id)) ?? "").toBe("");

	// It is back: the same press saves the note and closes the window.
	await page.unroute(address);
	await save.click();
	await expect(dialog).toBeHidden(SLOW);
	await expect(rowOf(page, id).getByText(NOTE)).toBeVisible(SLOW);
	await expect.poll(() => savedNote(api, id), SLOW).toBe(NOTE);
});

test("the banner and profile URL come off after Titan+ ends (#6478)", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const { api, page } = await player(browser, PLAYER);
	inDatabase("give Titan+", SET_PLUS, { DAYS: "30", KEY: PLAYER });
	await write(api, "PATCH", `${SETTINGS}/plus`, {
		background: `${DEMO_CDN}/avatars/00.svg`,
		customUrl: `sandvich${runId()}`,
	});
	inDatabase("end Titan+", SET_PLUS, { DAYS: "-1", KEY: PLAYER });

	await page.goto("/settings/general");
	const card = page.locator("#plus-profile");
	const url = card.getByRole("button", { name: "Remove: Profile URL" });
	const banner = card.getByRole("button", { name: "Remove: Profile banner" });
	await expect(url).toBeVisible(SLOW);
	await expect(banner).toBeVisible();
	await shoot(page, "6478-remove", [PHONE, DESKTOP], {
		at: card,
		suite: "design-proof",
	});
	await banner.click();
	await expect(banner).toHaveCount(0, SLOW);
	await url.click();
	await expect(url).toHaveCount(0, SLOW);
	const { body } = await api.get<{
		plus: { background: string; customUrl: string };
	}>(SETTINGS);
	expect(body.plus).toMatchObject({ background: "", customUrl: "" });
});
