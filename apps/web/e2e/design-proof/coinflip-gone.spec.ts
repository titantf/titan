// A coinflip that its host cancels while two pages show it (#4002): a visitor's
// and the host's own, in a second tab. Both say that it is no longer open.
import { expect, type Page, test } from "@playwright/test";

import { SLOW, write } from "../social-proof/kit";
import { enter, giveCoins, shoot } from "./kit";

const API = "/api/coinflip/coinflips";
const STAKE = 5;

const expectGone = async (page: Page, whose: RegExp) => {
	const main = page.getByRole("main");
	await expect(main.getByText(whose)).toBeVisible(SLOW);
	await expect(main.getByText("Open", { exact: true })).toHaveCount(0);
	await expect(main.getByRole("button", { name: /^Join as/ })).toHaveCount(0);
	await expect(main.getByRole("button", { name: /^Cancel/ })).toHaveCount(0);
};

test("a cancelled coinflip no longer shows as open on pages that are on it", async ({
	browser,
}) => {
	test.setTimeout(180_000);
	giveCoins("user");
	const host = await enter(browser, "user");
	const visitor = await enter(browser, "user2");
	const { number } = await write<{ number: number }>(host.api, "POST", API, {
		coins: STAKE,
		side: 1,
	});
	const path = `/arcade/coinflips/${number}`;

	await visitor.page.goto(path);
	await host.page.goto(path);
	await expect(
		visitor.page.getByRole("button", { name: /^Join as/ })
	).toBeVisible(SLOW);
	await expect(
		host.page.getByText("Waiting for someone to join your coinflip…")
	).toBeVisible(SLOW);
	await shoot(visitor.page, "coinflip-open-visitor");

	// The host cancels it somewhere else, as from another tab.
	await write(host.api, "POST", `${API}/${number}/cancel`, {});

	await expectGone(
		visitor.page,
		new RegExp(`Coinflip #${number} is no longer open\\. The host got back`)
	);
	await expectGone(
		host.page,
		new RegExp(`Coinflip #${number} is no longer open\\. You got back`)
	);
	await shoot(visitor.page, "coinflip-gone-visitor");
	await shoot(host.page, "coinflip-gone-host");
});
