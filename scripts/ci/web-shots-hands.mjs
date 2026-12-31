// The `double:`, `drag:`, `edges:`, `leads:`, `picture:`, `text:`, `touch:` and `turn` steps of web-shots.mjs: what a
// hand does with the pictures of a post, a game or the device. Same moves as apps/web/e2e/flows/edit-post.spec.ts.
import { ADDED } from "./web-shots-post-edit.mjs";

const PHONE_WIDTH = 600;
const MOVES = 10;
const PAST_PX = 12;

async function middle(node) {
	const box = await node.boundingBox();
	if (!box) {
		throw new Error("not on the page");
	}
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A double click in the middle of it. */
const double = (page, _name, target) =>
	page.locator(target).first().dblclick({ timeout: 10_000 });

/** `<selector> -> <selector>`: drags one past the other, by mouse or, on a phone, by finger after a hold. */
async function drag(page, name, target) {
	const [card, onto] = target
		.split(" -> ")
		.map((selector) => page.locator(selector).first());
	const from = await middle(card);
	const to = await middle(onto);
	const past = to.x + Math.sign(to.x - from.x) * PAST_PX;
	const steps = Array.from(
		{ length: MOVES },
		(_, i) => from.x + ((past - from.x) * (i + 1)) / MOVES
	);
	if (page.viewportSize().width >= PHONE_WIDTH) {
		await page.mouse.move(from.x, from.y);
		await page.mouse.down();
		for (const x of steps) {
			await page.mouse.move(x, from.y);
		}
		await page.waitForTimeout(300);
		await page.mouse.up();
		console.log(`${name}: dragged with the mouse`);
		return;
	}
	const line = await page.context().newCDPSession(page);
	const finger = (type, x) =>
		line.send("Input.dispatchTouchEvent", {
			touchPoints: x === undefined ? [] : [{ x, y: from.y }],
			type,
		});
	await finger("touchStart", from.x);
	await page.waitForTimeout(700);
	for (const x of steps) {
		await finger("touchMove", x);
	}
	await page.waitForTimeout(300);
	await finger("touchEnd");
	await line.detach();
	console.log(`${name}: dragged with a finger`);
}

/** Logs where everything it matches begins and ends across the screen. */
async function edges(page, name, target) {
	const all = await page.locator(target).evaluateAll((nodes) =>
		nodes
			.map((node) => node.getBoundingClientRect())
			.filter(({ width }) => width > 0)
			.map(({ left, right }) => `${left.toFixed(1)}-${right.toFixed(1)}`)
	);
	console.log(`${name}: edges "${target}" ${all.join(" ") || "none"}`);
}

/**
 * Clicks a link and logs where it leads by then, but stays on the page: some
 * links get their address on the press, such as Sign in (sign-in-link.tsx).
 */
async function leads(page, name, target) {
	await page.evaluate(() => {
		window.addEventListener(
			"click",
			(event) => {
				event.preventDefault();
				const link = event.target.closest("a");
				document.documentElement.dataset.leads = link?.href ?? "no link";
			},
			{ once: true }
		);
	});
	await page.locator(target).first().click({ timeout: 10_000 });
	const to = await page.evaluate(() => document.documentElement.dataset.leads);
	console.log(`${name}: "${target}" leads to ${to}`);
}

/** Gives a file field a picture of a map. */
async function picture(page, _name, target) {
	const answer = await page.request.get(ADDED);
	await page
		.locator(target)
		.last()
		.setInputFiles(
			{
				buffer: await answer.body(),
				mimeType: "image/webp",
				name: "test-picture.webp",
			},
			{ timeout: 10_000 }
		);
}

/**
 * The browser's own text size, as a player sets it (20 is Large, 24 Very large):
 * `rem` in media queries follows it, which no style on the page can do.
 */
async function text(page, name, px) {
	const size = Number(px);
	// Stays attached: the size ends with the session.
	const line = await page.context().newCDPSession(page);
	await line.send("Page.enable");
	await line.send("Page.setFontSizes", {
		fontSizes: { fixed: size, standard: size },
	});
	await page.reload({ timeout: 60_000, waitUntil: "domcontentloaded" });
	await page.waitForTimeout(6000);
	const seen = await page.evaluate(() => ({
		layout: matchMedia("(min-width: 48rem)").matches ? "desktop" : "phone",
		root: getComputedStyle(document.documentElement).fontSize,
	}));
	console.log(`${name}: text ${seen.root}, ${seen.layout} layout`);
}

/** A finger's tap: a real touch, which a click is not. */
async function touch(page, name, target) {
	const { x, y } = await middle(page.locator(target).first());
	await page.touchscreen.tap(x, y);
	console.log(`${name}: tapped "${target}" with a finger`);
}

/** The device on its side, or back: the window's width and height change places. */
async function turn(page, name) {
	const { height, width } = page.viewportSize();
	await page.setViewportSize({ height: width, width: height });
	console.log(`${name}: turned to ${height}x${width}`);
}

export const hands = { double, drag, edges, leads, picture, text, touch, turn };
