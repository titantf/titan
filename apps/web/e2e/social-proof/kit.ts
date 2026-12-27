// What the social proof walks share: a demo player at desktop or phone width,
// pictures named after the width, and database rows of an hour ago.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Locator } from "@playwright/test";

import { BASE_URL, SCREENSHOT_DIR, type SessionRole } from "../env";
import { forceTheme } from "../fixtures";
import {
	type Api,
	type ApiResult,
	clearRewards,
	openSession,
	type Session,
} from "../flows/helpers";
import { inDatabase } from "../two-step/kit";

const SHOTS = join(SCREENSHOT_DIR, "social-proof");
const SIZES = {
	desktop: { height: 900, width: 1440 },
	phone: { height: 844, width: 390 },
} as const;

export type Width = keyof typeof SIZES;
export const WIDTHS = ["desktop", "phone"] as const;
export const SLOW = { timeout: 30_000 };
/** For the check of `pressUntil`: after it, the button is pressed again. */
export const SOON = { timeout: 5000 };
/**
 * Long: a test machine has no graphics card, so the first 3D badge of a profile
 * keeps the page busy for up to ten seconds, and a press waits for that.
 */
const PRESS = SLOW;

export interface Screen extends Session {
	/** A click on desktop, a tap on the phone. */
	press: (on: Locator) => Promise<void>;
	/** Saves `<name>-desktop.png` or `<name>-phone.png`. */
	shoot: (name: string) => Promise<void>;
}

/** Nothing here may ever write on the real site: a local one, a seeded one. */
export function onlyLocal(): void {
	expect(["127.0.0.1", "localhost"]).toContain(new URL(BASE_URL).hostname);
}

export async function openScreen(
	browser: Browser,
	role: SessionRole,
	width: Width
): Promise<Screen> {
	const touch = width === "phone";
	const session = await openSession(browser, role, { touch });
	const { api, page } = session;
	await page.setViewportSize(SIZES[width]);
	await forceTheme(page, "dark");
	// "You earned a reward!" would cover the page.
	await clearRewards(api);
	mkdirSync(SHOTS, { recursive: true });
	return {
		...session,
		press: (on) => (touch ? on.tap(PRESS) : on.click(PRESS)),
		shoot: async (name) => {
			await page.waitForTimeout(600);
			await page.screenshot({
				animations: "disabled",
				path: join(SHOTS, `${name}-${width}.png`),
			});
		},
	};
}

/** Presses `button` until `opens` shows: a page may not listen at once. */
export async function pressToOpen(
	{ press }: Screen,
	button: Locator,
	opens: Locator
): Promise<void> {
	await expect(button).toBeVisible(SLOW);
	await expect(async () => {
		if (!(await opens.isVisible())) {
			await press(button);
		}
		await expect(opens).toBeVisible({ timeout: 5000 });
	}).toPass({ timeout: 45_000 });
}

/**
 * Presses `button` until `done` passes: a press before the page listens does
 * nothing. `done` has to see the press itself, not only the server's answer.
 */
export async function pressUntil(
	{ press }: Screen,
	button: Locator,
	done: () => Promise<void>
): Promise<void> {
	await expect(async () => {
		await press(button);
		await done();
	}).toPass({ timeout: 45_000 });
}

/**
 * The site Dialog: a drawer along the bottom on a phone, else mid-screen. The
 * drawer floats 8px off the edges, and the test browser's scrollbar takes 15px.
 */
export async function expectPlace(
	dialog: Locator,
	width: Width
): Promise<void> {
	const size = SIZES[width];
	await expect
		.poll(async () => {
			const box = await dialog.boundingBox();
			if (!box) {
				return "nowhere";
			}
			const atBottom = box.y + box.height >= size.height - 12;
			const wide = box.width >= size.width * 0.9;
			return atBottom && wide ? "phone" : `desktop ${atBottom}`;
		})
		.toBe(width === "phone" ? "phone" : "desktop false");
}

/** An API write that has to work; its answer. */
export async function write<T>(
	api: Api,
	method: Parameters<Api["send"]>[0],
	path: string,
	body?: unknown
): Promise<T> {
	const res: ApiResult<T> = await api.send<T>(method, path, body);
	expect(
		[200, 201],
		`${method} ${path}: ${res.status} ${JSON.stringify(res.body)}`
	).toContain(res.status);
	return res.body;
}

const AN_HOUR_AGO = `
	const { ObjectId } = db.mongoose.Types;
	for (const [model, id] of JSON.parse(process.env.ITEMS)) {
		const { matchedCount } = await db[model].collection.updateOne(
			{ _id: new ObjectId(id) },
			{ $set: { createdAt: new Date(Date.now() - 60 * 60_000) } }
		);
		if (matchedCount !== 1) {
			throw new Error("no " + model + " " + id);
		}
	}
`;

type Written =
	| "ForumCommentModel"
	| "ForumThreadModel"
	| "PostModel"
	| "ReplyModel";

/**
 * As if these were written an hour ago. The edits after it go through the real
 * API, so its two-minute quick-fix rule decides as it does on the live site.
 */
export const writtenAnHourAgo = (
	key: string,
	items: readonly (readonly [Written, string])[]
): string =>
	inDatabase("age what was written", AN_HOUR_AGO, {
		ITEMS: JSON.stringify(items),
		KEY: key,
	});
