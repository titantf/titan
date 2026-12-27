// Players' screenshots of a map (#426) on a desktop and a phone: a player sends
// one from the map's page, staff accept it in their queue, another player
// finds it in that map's gallery, and staff make it the map's thumbnail, the
// first picture at the top of the page.
import { expect, type Locator, type Page, test } from "@playwright/test";

import type { SessionRole } from "../env";
import { type Api, me, runId } from "../flows/helpers";
import {
	expectPlace,
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	WIDTHS,
	type Width,
} from "./kit";
import {
	drawPicture,
	MEDIA,
	type PictureStore,
	showStored,
	startPictureStore,
} from "./picture-store";

const SUBMISSIONS = "/api/gallery/submissions";
/** "Add the first one" while the map has none. */
const ADD = /^Add (the first one|a screenshot)$/;
/** The button, not the "Accepted" list; its shortcut is in the name. */
const ACCEPT = /^Accept(?!ed)/;
const WAITING = /^Waiting for staff: your screenshot/;
const AT_PHOTO = /[?&]photo=/;
/** The copies the server makes of an accepted picture, by width. */
const COPIES = [480, 960, 1600];
/** A map's page is a shared copy for half a minute, and one older after it. */
const SHARED = { intervals: [5000], timeout: 180_000 };

/** Another sender per width: a player may send five a day. */
const PLAYERS: Record<Width, { sender: SessionRole; viewer: SessionRole }> = {
	desktop: { sender: "user2", viewer: "user" },
	phone: { sender: "user", viewer: "user2" },
};

interface Shot {
	caption: string;
	/** BSP name. */
	map: string;
	store: PictureStore;
	width: Width;
}

interface Pictures {
	images: { caption?: string | null; id: string; thumbnail?: boolean }[];
}

const pathOf = (map: string) => `/maps/${encodeURIComponent(map)}`;

/** The map's gallery as this player gets it: the picture with `caption`. */
async function inGallery(api: Api, { caption, map }: Shot) {
	const { body, status } = await api.get<Pictures>(
		`/api/gallery/maps?map=${encodeURIComponent(map)}&order=added`
	);
	expect(status).toBe(200);
	return body.images.find((image) => image.caption === caption);
}

type Opener = (role: SessionRole, width: Width) => Promise<Screen>;

async function openMap(role: SessionRole, shot: Shot, open: Opener) {
	const screen = await open(role, shot.width);
	await showStored(screen.page, shot.store);
	await screen.page.goto(pathOf(shot.map));
	return screen;
}

const panelOf = (page: Page) =>
	page.locator('section[aria-labelledby="screenshots"]');

const tileOf = (page: Page, { caption }: Shot) =>
	panelOf(page)
		.getByRole("listitem")
		.filter({
			has: page.getByRole("button", { name: `Open picture. ${caption}` }),
		});

/** The browser really has the picture, at the width of that copy. */
async function expectPicture(image: Locator, width: number) {
	await image.scrollIntoViewIfNeeded(SLOW);
	await expect
		.poll(
			() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth),
			SLOW
		)
		.toBe(width);
}

/** The player sends the picture from the map's page. */
async function send(shot: Shot, open: Opener) {
	const { caption, width } = shot;
	const screen = await openMap(PLAYERS[width].sender, shot, open);
	const { api, page, press, shoot } = screen;
	const dialog = page.getByRole("dialog", { name: "Send a screenshot" });
	await pressToOpen(
		screen,
		panelOf(page).getByRole("button", { name: ADD }),
		dialog
	);
	await expectPlace(dialog, width);
	// Steam's own file name: the form reads the year from it.
	await dialog.locator('input[type="file"]').setInputFiles({
		buffer: drawPicture(caption),
		mimeType: "image/png",
		name: "20250121193411_1.png",
	});
	await expectPicture(dialog.getByAltText("Your screenshot"), 1280);
	await expect(dialog.getByRole("combobox", { name: "Year" })).toContainText(
		"2025"
	);
	await dialog.getByLabel("Caption").fill(caption);
	await shoot("426-send");
	const button = dialog.getByRole("button", { name: "Send for review" });
	await expect(button).toBeEnabled(SLOW);
	await press(button);

	// The player's own list opens, with the picture in it.
	const mine = page.getByRole("dialog", { name: "My submissions" });
	await expect(mine.getByText(caption)).toBeVisible(SLOW);
	await expect(mine.getByText("Waiting for staff").first()).toBeVisible();
	await shoot("426-sent");

	// Afterwards it waits on the map's page, for this player only.
	await page.goto(pathOf(shot.map));
	const waiting = panelOf(page)
		.getByRole("button", { name: WAITING })
		.filter({ hasText: caption });
	await expect(waiting).toBeVisible(SLOW);
	await page.reload();
	await expect(waiting).toBeVisible(SLOW);
	await waiting.scrollIntoViewIfNeeded();
	await shoot("426-waiting");
	expect(await inGallery(api, shot)).toBeUndefined();
	const { user } = await me(api);
	await screen.context.close();
	return user.name;
}

/** Staff find it in the queue and accept it. */
async function accept(shot: Shot, open: Opener) {
	const { caption, map, width } = shot;
	const staff = await open("mod", width);
	const { page, press, shoot } = staff;
	await page.goto("/admin/gallery");
	const large = page
		.getByRole("button", { name: "Open the screenshot full size" })
		.locator("img");
	await expect(large).toBeVisible(SLOW);
	const words = page.locator("main").getByText(caption, { exact: true });
	const next = page.getByRole("button", { name: "Next screenshot" });
	// The oldest one is first; ours is the last.
	await expect(async () => {
		if (!(await words.isVisible())) {
			await press(next);
		}
		await expect(words).toBeVisible({ timeout: 1000 });
	}).toPass({ timeout: 60_000 });
	await expect(page.getByText(`For the gallery of ${map}`)).toBeVisible();
	await expectPicture(large, 1280);
	await shoot("426-queue");
	await press(page.getByRole("button", { name: ACCEPT }));
	await expect(
		page.getByText("Accepted. It is in the map's gallery now.").first()
	).toBeVisible(SLOW);
	await expect(words).toHaveCount(0, SLOW);

	await page.goto("/admin/gallery?show=accepted");
	await expect(words).toBeVisible(SLOW);
	await page.reload();
	await expect(words).toBeVisible(SLOW);
	await shoot("426-accepted");
	await staff.context.close();
}

/** Another player finds it in the map's gallery; its key. */
async function find(shot: Shot, sender: string, open: Opener) {
	const { store, width } = shot;
	const screen = await openMap(PLAYERS[width].viewer, shot, open);
	const { api, page, press, shoot } = screen;
	const tile = tileOf(page, shot);
	await expect(tile).toBeVisible(SLOW);
	await page.reload();
	await expect(tile).toBeVisible(SLOW);
	await expect(tile.getByText(`By ${sender}`)).toBeVisible();
	await expect(
		tile.getByRole("button", { name: "Set as thumbnail" })
	).toHaveCount(0);
	const id = (await inGallery(api, shot))?.id ?? "";
	expect(id).not.toBe("");
	for (const copy of COPIES) {
		expect(store.open(`gallery/maps/${copy}/${id}.webp`)).toBeDefined();
	}
	const image = tile.locator("img");
	await expect(image).toHaveAttribute(
		"src",
		`${MEDIA}/gallery/maps/480/${id}.webp`
	);
	await expectPicture(image, 480);
	await shoot("426-gallery");
	await press(tile.getByRole("button", { name: "Open picture." }));
	await expect(page).toHaveURL(AT_PHOTO, SLOW);
	await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();
	await shoot("426-viewer");
	await screen.context.close();
	return id;
}

/** Staff pick it on the map's page. */
async function pick(shot: Shot, open: Opener) {
	const staff = await openMap("mod", shot, open);
	const { api, page, press, shoot } = staff;
	const tile = tileOf(page, shot);
	const button = tile.getByRole("button", { name: "Set as thumbnail" });
	await expect(button).toBeVisible(SLOW);
	await press(button);
	await expect(
		page.getByText("It is the map's thumbnail now.").first()
	).toBeVisible(SLOW);
	const chosen = tile.getByText("The map's thumbnail", { exact: true });
	await expect(chosen).toBeVisible(SLOW);
	await page.reload();
	await expect(chosen).toBeVisible(SLOW);
	await tile.scrollIntoViewIfNeeded();
	await shoot("426-picked");
	expect((await inGallery(api, shot))?.thumbnail).toBe(true);
	await staff.context.close();
}

/** The other player's page has it at the top, before any other picture. */
async function seeOnTop(shot: Shot, id: string, open: Opener) {
	const screen = await openMap(PLAYERS[shot.width].viewer, shot, open);
	const { page, shoot } = screen;
	const first = page.locator("section:has(> div > h1)").locator("img").first();
	const address = `${MEDIA}/gallery/maps/1600/${id}.webp`;
	await expect(async () => {
		await page.reload();
		await expect(first).toHaveAttribute("src", address, { timeout: 3000 });
	}).toPass(SHARED);
	// A phone gets a smaller copy of it (#1459).
	await expectPicture(first, shot.width === "phone" ? 960 : 1280);
	await shoot("426-thumbnail");
	await screen.context.close();
}

test("a player's screenshot becomes the map's thumbnail (#426)", async ({
	browser,
}) => {
	test.setTimeout(900_000);
	onlyLocal();
	const open: Opener = (role, width) => openScreen(browser, role, width);
	const store = await startPictureStore();
	try {
		const { api, context } = await open("user", "desktop");
		const status = await api.get<{ open: boolean }>(`${SUBMISSIONS}/status`);
		expect(
			status.body.open,
			"The API has no picture bucket: start it with the MEDIA_S3_* settings of .github/workflows/e2e-one.yml"
		).toBe(true);
		const maps = await api.get<{ items: { name: string }[] }>("/api/maps");
		await context.close();
		for (const [at, width] of WIDTHS.entries()) {
			await test.step(width, async () => {
				// A map of its own: the other one's picture is not at the top there.
				const map = maps.body.items[at]?.name;
				if (!map) {
					throw new Error("the demo site has fewer than two maps");
				}
				const caption = `Last point, run ${runId()} ${width}`;
				const shot: Shot = { caption, map, store, width };
				const sender = await send(shot, open);
				await accept(shot, open);
				const id = await find(shot, sender, open);
				await pick(shot, open);
				await seeOnTop(shot, id, open);
			});
		}
	} finally {
		await store.close();
	}
});
