// The rebirth window asks how many (#4587): minus, plus and Max, the result of
// that number before the confirm, and one confirm that does just that.
import { expect, test } from "@playwright/test";

import { ROLE_USERS } from "../env";
import { clickUntil } from "../flows/helpers";
import { SLOW } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { dialogWith, enter, shoot } from "./kit";

/** Level 1,200: pays for four rebirths. */
const READY = `
	await db.StoreItemModel.updateOne(
		{ legacyId: 2518 },
		{
			$setOnInsert: {
				name: "Legendary Chest",
				quality: "legendary",
				type: "chest",
			},
		},
		{ upsert: true }
	);
	await db.RebirthModel.deleteMany({ userId: user._id });
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $set: { score: 23_525_000 }, $unset: { rebirth: 1 } }
	);
`;

test("a player picks how many times to rebirth (#4587)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const { context, page } = await enter(browser, "user2");
	inDatabase("level 1,200", READY, { KEY: ROLE_USERS.user2 });

	await page.goto("/rebirth");
	const ask = dialogWith(page, "How many rebirths?");
	await clickUntil(
		page.getByRole("button", { exact: true, name: "Rebirth" }),
		ask
	);
	const many = ask.getByRole("textbox", { name: "Rebirths" });
	await expect(many).toHaveValue("1", SLOW);
	await expect(ask).toContainText("1,073");
	await expect(ask).toContainText("1x to 1.5x");
	await shoot(page, "4587-one", many);

	await ask.getByRole("button", { exact: true, name: "Max" }).click();
	await expect(many).toHaveValue("4");
	await expect(ask).toContainText("1x to 3x");
	await expect(
		ask.getByRole("button", { exact: true, name: "Rebirth 4 times" })
	).toBeVisible();
	await shoot(page, "4587-max", many);

	await ask.getByRole("button", { name: "One less" }).click();
	await ask.getByRole("button", { name: "One less" }).click();
	await expect(many).toHaveValue("2");
	await ask
		.getByRole("button", { exact: true, name: "Rebirth 2 times" })
		.dblclick();
	await expect(page.getByText("You are R2 now").first()).toBeVisible(SLOW);
	await expect(ask).toHaveCount(0, SLOW);
	await shoot(page, "4587-after");

	// The rest is still there: the window starts at 1 again.
	await clickUntil(
		page.getByRole("button", { exact: true, name: "Rebirth" }),
		ask
	);
	await expect(many).toHaveValue("1");
	await expect(ask).toContainText("Your XP pays for 2");
	await context.close();
});
