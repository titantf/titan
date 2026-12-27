// The window that opens chests: the mouse over the roll does not end it early
// (#2669), and a Chemistry Set that came on top is shown (#2670).
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import type { ChestJobStart } from "@hype/contracts/bulk-jobs";
import type { ChestReel, ItemDef } from "@hype/contracts/inventory";
import { expect, type Page, test } from "@playwright/test";

import { ROLE_USERS, SCREENSHOT_DIR } from "../env";
import { SLOW } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { enter, shoot } from "./kit";

const CHEST = "Supply Chest";
/** The roll takes 5600 ms (REEL_DURATION_MS); less for a late first frame. */
const ROLL_MS = 5000;
const FOUND = /^found=(.*)$/m;
const TITLE = /^(Opening|You unboxed) /;
/** The demo site has no legacy pictures: these are the site's own. */
const PICTURES = [
	"/art/items/afk-coffee.webp",
	"/art/items/afk-sandvich.webp",
	"/art/items/afk-toolbox.webp",
];
const SET_PICTURE = "afk-snowglobe.webp";

/** COUNT more chests for the player. */
const GIVE_CHESTS = `
	const { grantItems } = await import("./src/services/inventory/items");
	const item = await db.StoreItemModel.findOne({ name: process.env.NAME }).lean();
	await grantItems(
		{ steamId: user.steamId, userId: String(user._id) },
		String(item._id),
		Number(process.env.COUNT),
		undefined,
		{ cause: { origin: "unknown" } }
	);
`;

/** A Chemistry Set of the demo data, as the server sends an item. */
const READ_SET = `
	const { toItemDefView } = await import("./src/services/inventory/catalog");
	const set = await db.StoreItemModel.findOne({
		quality: "Sacred",
		type: "Chemistry Set",
	}).lean();
	console.log("found=" + JSON.stringify(toItemDefView(set)));
`;

/** What moved in the window, in milliseconds of the page's own clock. */
interface Roll {
	/** The strip started to move. */
	began: number | null;
	/** The strip's own movement ended. */
	ended: number | null;
	/** The window named what came out. */
	named: number | null;
	/** Pictures on the strip that ended growing or shrinking. */
	pictures: number[];
}

type Watched = Window & { chestRoll: Roll };

const giveChests = (key: string, count: number) =>
	inDatabase("give chests", GIVE_CHESTS, {
		COUNT: String(count),
		KEY: key,
		NAME: CHEST,
	});

const openingOf = (page: Page) =>
	page
		.getByRole("dialog")
		.filter({ has: page.getByRole("heading", { name: TITLE }) });

/** The player's chests, ready for a press. */
async function toChests(page: Page): Promise<void> {
	await page.goto("/inventory?category=Chest");
	await page
		.waitForLoadState("networkidle", { timeout: 10_000 })
		.catch(() => undefined);
}

/** Opens `count` chests of the one kind, as a player does. */
async function openChests(page: Page, count: number): Promise<void> {
	const row = page
		.getByRole("region", { name: "Open by kind" })
		.getByRole("listitem")
		.filter({ hasText: CHEST });
	const open = row.getByRole("button", { exact: true, name: "Open" });
	await expect(open).toBeVisible(SLOW);
	if (count > 1) {
		await row.getByLabel(`How many ${CHEST} to open`).fill(String(count));
	}
	await open.click();
}

/**
 * Writes down in the page when things happen, so a slow test machine cannot
 * change their order. In the capture phase: before the site hears of it.
 */
const watchRoll = (page: Page) =>
	page.evaluate(() => {
		const roll: Roll = { began: null, ended: null, named: null, pictures: [] };
		(window as unknown as Watched).chestRoll = roll;
		const stripOf = (el: Element) => el.closest(".will-change-transform");
		const onStrip = (event: TransitionEvent): Element | null => {
			const { target } = event;
			return event.propertyName === "transform" &&
				target instanceof Element &&
				target.closest('[role="dialog"]') &&
				stripOf(target)?.querySelector(".item-frame")
				? target
				: null;
		};
		document.addEventListener(
			"transitionrun",
			(event) => {
				const target = onStrip(event);
				if (target && target === stripOf(target)) {
					roll.began ??= performance.now();
				}
			},
			true
		);
		document.addEventListener(
			"transitionend",
			(event) => {
				const target = onStrip(event);
				if (!target) {
					return;
				}
				if (target === stripOf(target)) {
					roll.ended ??= performance.now();
				} else if (target.tagName === "IMG") {
					roll.pictures.push(performance.now());
				}
			},
			true
		);
		new MutationObserver(() => {
			const dialogs = [...document.querySelectorAll('[role="dialog"]')];
			if (dialogs.some((el) => el.textContent?.includes("You unboxed"))) {
				roll.named ??= performance.now();
			}
		}).observe(document.body, {
			characterData: true,
			childList: true,
			subtree: true,
		});
	});

const rollOf = (page: Page) =>
	page.evaluate(() => (window as unknown as Watched).chestRoll);

test("the mouse over the roll does not end it early (#2669)", async ({
	browser,
}) => {
	test.setTimeout(240_000);
	const { page } = await enter(browser, "user2");
	giveChests(ROLE_USERS.user2, 1);
	await page.emulateMedia({ reducedMotion: "no-preference" });
	// Every tile gets a picture: words and drawn items do not grow.
	await page.route("**/api/inventory/chests/*/reel", async (route) => {
		const response = await route.fetch();
		const reel = (await response.json()) as ChestReel;
		const items = reel.items.map((item, index) => ({
			...item,
			function: "",
			image: PICTURES[index % PICTURES.length],
			type: "Miscellaneous",
		}));
		await route.fulfill({ json: { ...reel, items }, response });
	});
	await toChests(page);
	await watchRoll(page);
	await openChests(page, 1);

	const opening = openingOf(page);
	const reel = opening
		.locator('[aria-hidden="true"]')
		.filter({ has: page.locator(".item-frame") })
		.first();
	await expect(reel).toBeVisible(SLOW);
	const box = await reel.boundingBox();
	if (!box) {
		throw new Error("the roll has no place on the page");
	}

	const shots = join(SCREENSHOT_DIR, "design-proof");
	mkdirSync(shots, { recursive: true });
	let side = 4;
	let taken = false;
	// The mouse stays on the roll, never quite still, until the result is there.
	await expect
		.poll(
			async () => {
				side = -side;
				await page.mouse.move(
					box.x + box.width / 2 + side,
					box.y + box.height / 2
				);
				const { named, pictures } = await rollOf(page);
				if (!taken && named === null && pictures.length > 0) {
					taken = true;
					// Not `shoot`: it ends every movement on the page.
					await page.screenshot({
						path: join(shots, "2669-mouse-on-roll.png"),
					});
				}
				return named !== null;
			},
			{ intervals: [50], timeout: 30_000 }
		)
		.toBe(true);

	const { began, ended, named, pictures } = await rollOf(page);
	if (began === null || named === null) {
		throw new Error("the chest opened without a roll");
	}
	const firstPicture = (pictures[0] ?? Number.POSITIVE_INFINITY) - began;
	// A picture grew under the mouse while the strip still moved...
	expect(firstPicture).toBeLessThan(ROLL_MS);
	// ...and the result still waited for the whole roll.
	expect(named - began).toBeGreaterThanOrEqual(ROLL_MS);
	// `ended` is null when the site's own guard for a lost event came first.
	expect(named).toBeGreaterThanOrEqual(ended ?? began + ROLL_MS);

	await expect(
		opening.getByRole("button", { exact: true, name: "Done" })
	).toBeVisible(SLOW);
	await shoot(page, "2669-landed");
});

test("a Chemistry Set that came on top is shown, 1 to 10 chests (#2670)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	const { page } = await enter(browser, "modNew");
	giveChests(ROLE_USERS.modNew, 14);
	const said = inDatabase("read a Chemistry Set", READ_SET, {
		KEY: ROLE_USERS.modNew,
	});
	const set: ItemDef = {
		...(JSON.parse(FOUND.exec(said)?.[1] ?? "") as ItemDef),
		image: `/art/items/${SET_PICTURE}`,
	};
	let dropped = 0;
	// The server opens the chests for real. A set drops too rarely to wait for,
	// so its answer gets one here, in the field where the server puts it.
	await page.route("**/api/inventory/chests/jobs", async (route) => {
		const response = await route.fetch();
		const answer = (await response.json()) as ChestJobStart;
		const results =
			answer.results?.map((result, index) => ({
				...result,
				chemistrySet: index < dropped ? set : null,
			})) ?? null;
		await route.fulfill({ json: { ...answer, results }, response });
	});

	for (const [chests, sets] of [
		[1, 1],
		[3, 1],
		[10, 2],
	] as const) {
		dropped = sets;
		await toChests(page);
		await openChests(page, chests);
		const opening = openingOf(page);
		// The roll ends by itself.
		const done = opening.getByRole("button", { exact: true, name: "Done" });
		await expect(done).toBeVisible(SLOW);
		await expect(
			opening.getByRole("heading", { name: `You unboxed ${chests} item` })
		).toBeVisible();

		const onTop = opening.getByText("Came on top").locator("..");
		await expect(onTop).toBeVisible();
		const names = onTop.getByText(set.name, { exact: true });
		await expect(names).toHaveCount(sets);
		await expect(names.first()).toBeVisible();
		// A small tile loads the small copy: the same file in another folder.
		const pictures = onTop.locator(`img[src$="/${SET_PICTURE}"]`);
		await expect(pictures).toHaveCount(sets);
		await expect(pictures.first()).toBeVisible();
		await expect
			.poll(
				() =>
					pictures.evaluateAll((all) =>
						all.every((img) => (img as HTMLImageElement).naturalWidth > 0)
					),
				SLOW
			)
			.toBe(true);
		await shoot(page, `2670-set-from-${chests}`, onTop);
		await done.click();
		await expect(opening).toHaveCount(0);
	}
});
