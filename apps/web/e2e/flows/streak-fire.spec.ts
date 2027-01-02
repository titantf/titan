// The streak fire burns in every browser (#655): with WebGL, without it, where
// only the processor draws it, and after the browser took it away. Each fire in the tiers dialog has to be a
// moving flame in its tier's colour; the CSS stand-in must not show.
import { expect, type Page, test } from "@playwright/test";

import { me, openSession } from "./helpers";

interface Fire {
	/** Opaque pixels of the canvas, 0 to 1. */
	filled: number;
	mode: string | null;
	picture: string;
	plain: boolean;
}

const readFires = (page: Page): Promise<Fire[]> =>
	page.getByRole("dialog", { name: "Streak fire" }).evaluate((dialog) =>
		[...dialog.querySelectorAll(".streak-fire")].map((box) => {
			const canvas = box.querySelector("canvas");
			const pixels = canvas
				?.getContext("2d")
				?.getImageData(0, 0, canvas.width, canvas.height).data;
			let filled = 0;
			for (let i = 3; i < (pixels?.length ?? 0); i += 4) {
				filled += (pixels?.[i] ?? 0) > 128 ? 1 : 0;
			}
			return {
				filled: filled / ((pixels?.length ?? 4) / 4),
				mode: box.getAttribute("data-fire"),
				picture: canvas?.toDataURL() ?? "",
				plain: box.hasAttribute("data-plain"),
			};
		})
	);

/**
 * A page clock that never shows a slow frame. A machine without a graphics
 * card draws few frames a second, and the site then holds its fires still on
 * purpose (tf-stage pace.ts); here each fire has to be seen moving.
 */
const smoothClock = (page: Page) =>
	page.addInitScript(() => {
		const LONGEST = 20;
		const real = performance.now.bind(performance);
		const nextFrame = window.requestAnimationFrame.bind(window);
		let seen = real();
		let clock = seen;
		const onFrame = (at: number) => {
			if (at > seen) {
				clock += Math.min(at - seen, LONGEST);
				seen = at;
			}
			return clock;
		};
		performance.now = () =>
			clock + Math.min(Math.max(real() - seen, 0), LONGEST);
		window.requestAnimationFrame = (callback) =>
			nextFrame((at) => callback(onFrame(at)));
		// It keeps going while nothing on the page moves.
		const keep = (at: number) => {
			onFrame(at);
			nextFrame(keep);
		};
		nextFrame(keep);
	});

/**
 * What the browser says when a page wants WebGL on a graphics card. The test
 * machines have none, so the answer is set here: "card" lets the shader run as
 * it does on a player's card, "none" refuses the way a browser without one does.
 */
const graphicsCard = (page: Page, answer: "card" | "none") =>
	page.addInitScript((has) => {
		const original = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			kind: string,
			options?: WebGLContextAttributes
		) {
			const picky =
				kind.startsWith("webgl") && options?.failIfMajorPerformanceCaveat;
			if (picky && has === "none") {
				return null;
			}
			return Reflect.apply(original, this, [
				kind,
				picky ? { ...options, failIfMajorPerformanceCaveat: false } : options,
			]);
		} as typeof original;
	}, answer);

async function openTiers(page: Page) {
	await smoothClock(page);
	// Tall enough for all the fires: those scrolled out of sight stand still.
	await page.setViewportSize({ height: 1400, width: 1440 });
	// The item-found window would open on top.
	await page.route("**/api/inventory/found", (route) =>
		route.fulfill({ json: { items: [] } })
	);
	await page.goto("/dailies");
	await page.getByRole("button", { name: /Show the streak tiers/ }).click();
	await expect(page.getByRole("dialog", { name: "Streak fire" })).toBeVisible();
}

/** Every fire the dialog shows is a flame of real size that keeps moving. */
async function expectBurning(page: Page, mode: "cpu" | "gpu") {
	await expect
		.poll(
			async () =>
				(await readFires(page)).filter(
					(fire) => fire.mode === mode && fire.filled > 0.12 && !fire.plain
				).length
		)
		.toBeGreaterThanOrEqual(8);
	const before = await readFires(page);
	// Each one moves on; a slow machine needs longer for all of them.
	await expect
		.poll(
			async () =>
				(await readFires(page)).filter(
					(fire, i) => fire.picture === before[i]?.picture
				).length,
			{ timeout: 20_000 }
		)
		.toBe(0);
}

test("streak fire burns without WebGL", async ({ browser }) => {
	const { page } = await openSession(browser, "user");
	await page.addInitScript(() => {
		const original = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			kind: string,
			...rest: unknown[]
		) {
			return kind.startsWith("webgl")
				? null
				: Reflect.apply(original, this, [kind, ...rest]);
		} as typeof original;
	});
	await openTiers(page);
	await expectBurning(page, "cpu");
});

test("streak fire does not wait for WebGL that the processor draws", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await graphicsCard(page, "none");
	await openTiers(page);
	await expectBurning(page, "cpu");
});

test("streak fire keeps burning when the browser takes WebGL away and gives it back", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await graphicsCard(page, "card");
	await page.addInitScript(() => {
		const original = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			kind: string,
			...rest: unknown[]
		) {
			const context = Reflect.apply(original, this, [kind, ...rest]);
			if (kind === "webgl" && context) {
				(window as unknown as { fireGl: unknown }).fireGl ??= context;
			}
			return context;
		} as typeof original;
	});
	await openTiers(page);
	await expectBurning(page, "gpu");
	const lose = (call: "loseContext" | "restoreContext") =>
		page.evaluate((name) => {
			const store = window as unknown as {
				fireGl: WebGLRenderingContext;
				fireLoss?: WEBGL_lose_context | null;
			};
			store.fireLoss ??= store.fireGl.getExtension("WEBGL_lose_context");
			store.fireLoss?.[name]();
		}, call);
	await lose("loseContext");
	await expectBurning(page, "cpu");
	await lose("restoreContext");
	await expectBurning(page, "gpu");
});

test("an avatar anywhere burns for a player on a streak, and only for them", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const { steamId } = (await me(api)).profile;
	await page.route("**/api/social/streaks", (route) =>
		route.fulfill({ json: { streaks: { [steamId]: 12 } } })
	);
	await smoothClock(page);
	await graphicsCard(page, "card");
	await page.goto("/leaderboards/career");
	const fires = page.locator('[data-slot="avatar"] .streak-fire:visible');
	// The streaks are asked for once the page's own code runs, seconds later on
	// a busy machine.
	await expect(fires.first()).toHaveAttribute("data-streak-tier", "green", {
		timeout: 30_000,
	});
	const picture = () =>
		fires
			.first()
			.evaluate((box) => box.querySelector("canvas")?.toDataURL() ?? "");
	await expect(fires.first()).toHaveAttribute("data-fire", "gpu");
	const before = await picture();
	await expect.poll(picture, { timeout: 20_000 }).not.toBe(before);
	// Every fire on the page is this player's.
	const owners = await page
		.locator(".avatar-fire")
		.evaluateAll((all) => all.map((el) => el.getAttribute("data-flair-owner")));
	expect(new Set(owners)).toEqual(new Set([`u${steamId}`]));
	// The avatars keep the page as wide as it was.
	expect(
		await page.evaluate(
			() =>
				document.documentElement.scrollWidth <=
				document.documentElement.clientWidth
		)
	).toBe(true);
});
