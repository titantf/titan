// Mines, Plinko and Slide (#6313), each played from the bet to the check of its
// hash: a round that survives a reload, a cash-out, a loss, balls that fall one
// after the other, and the coins of every round in the wallet history. Nothing
// is set in the database but coins and the age; where the mines are is read
// there, so that the walk finds gems and then a mine.
import { minesMultiplier } from "@hype/contracts/mines-rules";
import type {
	MinesRound,
	PlinkoRound,
	SlideRound,
	SoloVerification,
} from "@hype/contracts/solo";
import { type SoloGame, soloPayout } from "@hype/contracts/solo-rules";
import { type Browser, expect, type Page, test } from "@playwright/test";

import { ROLE_USERS, type SessionRole } from "../env";
import { type Api, clickUntil } from "../flows/helpers";
import { DESKTOP, PHONE, shoot as shootPage } from "../new-marks/kit";
import { SLOW } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { coinsAt, enter, giveCoins } from "./kit";

const PLAYER = "user2";
/** Nobody else moves the coins of this player: Slide reads the whole balance. */
const ALONE = "mod";
const BET = 10;
const MINES = 3;
const IPAD = { height: 1180, width: 820 };

const OF_AGE = `
	await db.UserModel.collection.updateMany(
		{ _id: user._id },
		{ $set: { ageBracket: "18plus" } }
	);
`;

/** The tiles of the round that is ready, the mines first. */
const READ_ORDER = `
	const ready = await db.CasinoSoloRoundModel.findOne({
		game: "mines",
		status: "ready",
		userId: user._id,
	})
		.select("+result")
		.lean();
	console.log("order=" + ready?.result);
`;
const ORDER_RE = /order=([\d,]+)/;

const pathOf = (game: SoloGame) => `/arcade/${game}`;
const apiOf = (game: SoloGame) => `/api/casino/${game}`;

async function openGame(
	browser: Browser,
	game: SoloGame,
	player: SessionRole = PLAYER
) {
	giveCoins(player);
	inDatabase("say the age", OF_AGE, { KEY: ROLE_USERS[player] });
	const session = await enter(browser, player);
	const main = session.page.getByRole("main").first();
	await session.page.goto(pathOf(game));
	await expect(main.getByLabel("Lucky coins", { exact: true })).toBeVisible(
		SLOW
	);
	return {
		...session,
		main,
		/** Without the walk's own waits: a ball or a reel does not wait. */
		now: async (name: string) => {
			await session.page.screenshot({
				path: test.info().outputPath(`${name}.png`),
			});
		},
		shoot: (name: string) =>
			shootPage(session.page, `6313-${name}`, [PHONE, IPAD, DESKTOP], {
				suite: "design-proof",
			}),
	};
}

const roundsOf = async <Round>(api: Api, game: SoloGame): Promise<Round[]> =>
	(await api.get<{ items: Round[] }>(`${apiOf(game)}/mine`)).body.items;

/** Nothing hangs out of the page at the side on a phone. */
async function expectFits(page: Page) {
	await page.setViewportSize(PHONE);
	await expect
		.poll(() =>
			page.evaluate(
				() => document.documentElement.scrollWidth - window.innerWidth
			)
		)
		.toBeLessThanOrEqual(0);
	await page.setViewportSize(DESKTOP);
}

/** The history names the round, and its seeds give the hash from before. */
async function expectFair(
	{ api, page }: { api: Api; page: Page },
	game: SoloGame,
	{ hash, number }: { hash: string; number: number }
) {
	const main = page.getByRole("main").first();
	await page.goto(`${pathOf(game)}/history`);
	const check = main.locator(`a[href$="number=${number}"]`);
	await expect(check).toBeVisible(SLOW);
	await expectFits(page);
	await check.click();
	await expect(main.getByText("Verified", { exact: true })).toBeVisible(SLOW);
	const { body } = await api.get<SoloVerification>(
		`${apiOf(game)}/verify?number=${number}`
	);
	expect(body).toMatchObject({ computedHash: hash, hash, matches: true });
	await expectFits(page);
}

const WALLET_RE = /Lucky coins: ([\d,]+)/;

/** The lucky coins at the top of the site. */
async function coinsOnTop(page: Page): Promise<number> {
	const title = await page
		.getByTestId("balances")
		.first()
		.getAttribute("title");
	return Number(WALLET_RE.exec(title ?? "")?.[1]?.replaceAll(",", ""));
}

/** After a bet the bar lies under the board, not on its result. */
const expectBoardClear = (page: Page) =>
	expect
		.poll(() =>
			page.evaluate(() => {
				const edge = (part: string) =>
					document.querySelector(part)?.getBoundingClientRect();
				const board = edge("[data-solo-board]")?.bottom ?? 0;
				return (edge("[data-table-bar]")?.top ?? 0) - board;
			})
		)
		.toBeGreaterThanOrEqual(0);

test("Mines: gems, a reload, a cash-out and a mine (#6313)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	const game = await openGame(browser, "mines");
	const { api, main, page, shoot } = game;
	const tiles = main.locator("fieldset button");
	const before = await coinsAt(api, "mines");
	const start = main.getByRole("button", { name: /^(Start|Play again)$/ });
	const out = main.getByRole("button", { name: /^(Cash out|Take back)/ });

	const begin = async () => {
		const said = inDatabase("read the board", READ_ORDER, {
			KEY: ROLE_USERS[PLAYER],
		});
		const order = (ORDER_RE.exec(said)?.[1] ?? "").split(",").map(Number);
		expect(order).toHaveLength(25);
		await main.getByLabel("Lucky coins", { exact: true }).fill(String(BET));
		await clickUntil(start, out);
		return { gems: order.slice(MINES), mines: order.slice(0, MINES) };
	};
	const press = async (tile: number | undefined, name: RegExp) => {
		await tiles.nth(tile ?? 0).click();
		await expect(tiles.nth(tile ?? 0)).toHaveAccessibleName(name, SLOW);
	};

	await shoot("mines-table");
	await expectFits(page);
	const first = await begin();
	await expectBoardClear(page);
	for (const tile of first.gems.slice(0, 3)) {
		await press(tile, /gem/i);
	}
	await page.reload();
	await expect(out).toBeVisible(SLOW);
	await expect(tiles.nth(first.gems[0] ?? 0)).toHaveAccessibleName(/gem/i);
	await press(first.gems[3], /gem/i);
	await shoot("mines-open");
	await expectFits(page);
	await page.setViewportSize(PHONE);
	await out.click();
	await expect(main.locator('p[role="status"]')).toContainText("You got", SLOW);
	await expectBoardClear(page);
	await shoot("mines-paid");
	await page.setViewportSize(DESKTOP);
	const payout = soloPayout(BET, minesMultiplier(MINES, 4));
	expect((await roundsOf<MinesRound>(api, "mines"))[0]).toMatchObject({
		coins: BET,
		hit: null,
		payout,
		status: "settled",
	});
	expect(await coinsAt(api, "mines")).toBe(before - BET + payout);

	const second = await begin();
	await press(second.gems[0], /gem/i);
	await press(second.mines[0], /mine/i);
	await expect(main.locator('p[role="status"]')).toContainText(
		"You hit a mine",
		SLOW
	);
	await shoot("mines-hit");
	const [lost] = await roundsOf<MinesRound>(api, "mines");
	expect(lost).toMatchObject({ hit: second.mines[0], payout: 0 });
	expect(await coinsAt(api, "mines")).toBe(before - 2 * BET + payout);
	if (lost) {
		await expectFair(game, "mines", lost);
	}
	await game.context.close();
});

test("Plinko: three balls and what they pay (#6313)", async ({ browser }) => {
	test.setTimeout(300_000);
	const game = await openGame(browser, "plinko");
	const { api, main, now, page, shoot } = game;
	const before = await coinsAt(api, "plinko");
	const drop = main.getByRole("button", { name: "Drop ball" });
	const status = main.locator('p[role="status"]');

	await shoot("plinko-table");
	await expectFits(page);
	await main.getByLabel("Lucky coins", { exact: true }).fill(String(BET));
	await clickUntil(drop, status.getByText("The ball is falling."));
	await drop.click();
	await drop.click();
	for (const shot of ["a", "b", "c", "d", "e"]) {
		await now(`plinko-falls-${shot}`);
		await page.waitForTimeout(250);
	}
	await expectBoardClear(page);
	await expect(status).toContainText("The ball paid", SLOW);
	await expect
		.poll(async () => (await roundsOf(api, "plinko")).length, SLOW)
		.toBeGreaterThanOrEqual(3);
	await page.waitForTimeout(4000);
	await shoot("plinko-paid");
	const rounds = await roundsOf<PlinkoRound>(api, "plinko");
	expect(new Set(rounds.map(({ number }) => number)).size).toBe(rounds.length);
	const won = rounds.reduce((sum, one) => sum + one.payout - one.coins, 0);
	for (const one of rounds) {
		expect(one.payout).toBe(soloPayout(one.coins, one.multiplier));
	}
	expect(await coinsAt(api, "plinko")).toBe(before + won);
	const [last] = rounds;
	if (last) {
		await expectFair(game, "plinko", last);
	}
	await game.context.close();
});

test("Slide: the reel runs to its result, also without motion (#6313)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	const game = await openGame(browser, "slide", ALONE);
	const { api, main, now, page, shoot } = game;
	const before = await coinsAt(api, "slide");
	const slide = main.getByRole("button", { exact: true, name: "Slide" });
	const status = main.locator('p[role="status"]');

	await shoot("slide-table");
	await expectFits(page);
	await main.getByLabel("Lucky coins", { exact: true }).fill(String(BET));
	// The lowest target nearly always wins, so there is a win to keep quiet.
	await main.getByRole("textbox", { name: "Target" }).fill("1.01");
	const top = await coinsOnTop(page);
	await clickUntil(slide, status.getByText(/^The reel is running/));
	for (const shot of ["a", "b", "c", "d"]) {
		const shown = await coinsOnTop(page);
		if (await status.getByText(/^The reel is running/).isVisible()) {
			expect(shown).toBe(top - BET);
		}
		await now(`slide-runs-${shot}`);
		await page.waitForTimeout(400);
	}
	await expect(status).toContainText("It stopped at", SLOW);
	const [run] = await roundsOf<SlideRound>(api, "slide");
	await expect
		.poll(() => coinsOnTop(page), SLOW)
		.toBe(top - BET + (run?.payout ?? 0));
	await shoot("slide-over");
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.setViewportSize(PHONE);
	await page.waitForTimeout(500);
	await slide.click();
	await expectBoardClear(page);
	await expect
		.poll(async () => (await roundsOf(api, "slide")).length, SLOW)
		.toBe(2);
	await expect(status).toContainText("It stopped at", SLOW);
	await now("slide-phone");
	const rounds = await roundsOf<SlideRound>(api, "slide");
	for (const { coins, payout, result, target } of rounds) {
		expect(payout).toBe(result >= target ? soloPayout(coins, target) : 0);
	}
	const won = rounds.reduce((sum, one) => sum + one.payout - one.coins, 0);
	expect(await coinsAt(api, "slide")).toBe(before + won);
	const [last] = rounds;
	if (last) {
		await expectFair(game, "slide", last);
	}
	await game.context.close();
});
