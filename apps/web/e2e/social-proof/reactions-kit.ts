// What the walks of reactions (#6345) and of the emoji picker (#6344) share: a
// hold by finger and by mouse, the tray, the chips, and a pick by name.
import { expect, type Locator, type Page } from "@playwright/test";

import { centre, type Look } from "./forum-kit";
import { pressToOpen, SLOW } from "./kit";

export const PARTY = "\u{1F389}";
export const FIRE = "\u{1F525}";
/** Longer than the hold that opens the tray. */
const LONG_ENOUGH = 700;

export const heartOf = (row: Locator) =>
	row.getByRole("button", { name: /^(Unlike|Like)$/ }).first();

export const trayOf = ({ page }: Look) => page.locator("[data-reaction-tray]");

/** The whole picker: a popover on a computer, a drawer on a phone. */
export const pickerOf = ({ page }: Look) => page.locator("[data-emote-picker]");

export const chipOf = ({ page }: Look, id: string, reaction: string) =>
	page.locator(`#reactions-${id} [data-reaction="${reaction}"]`);

export async function expectChip(
	screen: Look,
	id: string,
	reaction: string,
	{ count, own }: { count: number; own: boolean }
): Promise<void> {
	const chip = chipOf(screen, id, reaction);
	await expect(chip).toHaveText(`${reaction}${count}`, SLOW);
	await expect(chip).toHaveAttribute("aria-pressed", String(own));
}

async function middleOf(on: Locator) {
	const box = await on.boundingBox();
	if (!box) {
		throw new Error("it has no place on the page");
	}
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

interface Point {
	x: number;
	y: number;
}

/** A finger on the page: down, moved, up. */
async function fingerOn(page: Page) {
	const finger = await page.context().newCDPSession(page);
	const send = (
		type: "touchEnd" | "touchMove" | "touchStart",
		touchPoints: Point[]
	) => finger.send("Input.dispatchTouchEvent", { touchPoints, type });
	return {
		down: (at: Point) => send("touchStart", [at]),
		move: (at: Point) => send("touchMove", [at]),
		up: async () => {
			await send("touchEnd", []);
			await finger.detach();
		},
	};
}

/** Holds `on` with a finger on a phone, with the mouse on a computer. */
export async function hold(screen: Look, on: Locator): Promise<void> {
	const { page, width } = screen;
	await centre(on);
	const at = await middleOf(on);
	if (width === "phone") {
		const finger = await fingerOn(page);
		await finger.down(at);
		await page.waitForTimeout(LONG_ENOUGH);
		await finger.up();
		return;
	}
	await page.mouse.move(at.x, at.y);
	await page.mouse.down();
	await page.waitForTimeout(LONG_ENOUGH);
	await page.mouse.up();
}

/** Starts to scroll with the finger on `on` and stays there. */
export async function scrollFrom({ page }: Look, on: Locator): Promise<void> {
	await centre(on);
	const { x, y } = await middleOf(on);
	const finger = await fingerOn(page);
	await finger.down({ x, y });
	for (const moved of [6, 14, 24, 36]) {
		await finger.move({ x, y: y - moved });
	}
	await page.waitForTimeout(LONG_ENOUGH);
	await finger.up();
}

/** Holds the heart until its tray stands inside the screen, and stays. */
export async function holdHeart(screen: Look, row: Locator): Promise<void> {
	const { page } = screen;
	const heart = heartOf(row);
	const tray = trayOf(screen);
	await expect(heart).toBeVisible(SLOW);
	await expect(async () => {
		await hold(screen, heart);
		await expect(tray).toBeVisible({ timeout: 5000 });
	}).toPass({ timeout: 45_000 });
	// Letting go neither closed it nor pressed the heart.
	await page.waitForTimeout(500);
	await expect(tray).toBeVisible();
	const box = await tray.boundingBox();
	const wide = page.viewportSize()?.width ?? 0;
	expect(box?.x).toBeGreaterThanOrEqual(0);
	expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(wide);
	expect(box?.y).toBeGreaterThanOrEqual(0);
}

/** Presses the emote or emoji of this name, found by the search. */
export async function pickByName(
	screen: Look,
	name: string,
	words = name
): Promise<void> {
	const picker = pickerOf(screen);
	await expect(picker).toBeVisible(SLOW);
	await picker
		.getByRole("searchbox", { name: "Search emotes and emoji" })
		.fill(words);
	const cell = picker.getByTitle(name, { exact: true }).first();
	await expect(cell).toBeVisible(SLOW);
	await screen.press(cell);
	await expect(picker).toHaveCount(0, SLOW);
}

/** Opens the full picker of a row through its button, the tray and the plus. */
export async function openAll(screen: Look, button: Locator): Promise<void> {
	const more = trayOf(screen).getByRole("button", { name: "More reactions" });
	await pressToOpen(screen, button, more);
	await screen.press(more);
	await expect(pickerOf(screen)).toBeVisible(SLOW);
	await expect(trayOf(screen)).toHaveCount(0);
}

/** What a text box holds, a plain one or the rich editor. */
export const wordsIn = (box: Locator): Promise<string> =>
	box.evaluate((el) =>
		el instanceof HTMLTextAreaElement
			? el.value
			: ((el as HTMLElement).innerText ?? "")
	);
