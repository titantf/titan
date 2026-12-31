// What the walks of new features share: a signed-in player on a wide screen,
// pictures light and dark at both widths, and the question before a purchase.
import type { LedgerItem } from "@hype/contracts/ledger";
import type { Browser, Locator, Page } from "@playwright/test";

import { ROLE_USERS, type SessionRole } from "../env";
import {
	type Api,
	clearRewards,
	openSession,
	type Session,
} from "../flows/helpers";
import { DESKTOP, PHONE, shoot as shootPage } from "../new-marks/kit";
import { onlyLocal } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";

const GIVE_COINS = `
	const { credit } = await import("@hype/db/lib/wallet");
	await credit(user._id, "luckycoins", 100, {
		reason: "seed.demo",
		ref: { type: "Seed" },
	});
`;

export const shoot = (page: Page, name: string, at?: Locator) =>
	shootPage(page, name, [PHONE, DESKTOP], { at, suite: "design-proof" });

/** A demo player on this browser. Never on the real site. */
export async function enter(
	browser: Browser,
	role: SessionRole
): Promise<Session> {
	onlyLocal();
	const session = await openSession(browser, role);
	await session.page.setViewportSize(DESKTOP);
	// "You earned a reward!" would cover the page.
	await clearRewards(session.api);
	return session;
}

/** 100 more Lucky Coins for demo players: the demo data leaves them few. */
export function giveCoins(...roles: SessionRole[]): void {
	onlyLocal();
	for (const role of roles) {
		inDatabase("give Lucky Coins", GIVE_COINS, { KEY: ROLE_USERS[role] });
	}
}

/**
 * What a player won and lost at one game, from the wallet history. Not the
 * balance: another walk can play with the same demo player at the same time.
 */
export async function coinsAt(
	api: Api,
	game: "crash" | "mines" | "plinko" | "slide" | "votebet"
): Promise<number> {
	const { body } = await api.get<{ items: LedgerItem[] }>(
		"/api/commerce/ledger?currency=luckycoins&limit=50"
	);
	return body.items
		.filter(({ reason }) => reason.startsWith(`casino.${game}.`))
		.reduce((sum, { delta }) => sum + delta, 0);
}

/** The dialog that has this text, whichever kind it is. */
export const dialogWith = (page: Page, text: RegExp | string) =>
	page
		.getByRole("alertdialog")
		.or(page.getByRole("dialog"))
		.filter({ hasText: text });

/** Gives a staff action its reason and presses its button. */
export async function giveReason(
	page: Page,
	title: RegExp | string,
	reason: string,
	button: string
): Promise<void> {
	const question = dialogWith(page, title);
	await question.getByLabel("Reason").fill(reason);
	await question.getByRole("button", { exact: true, name: button }).click();
}
