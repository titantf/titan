// Two faults of the search #6419, on a desktop and a phone, with pictures: a
// preset name of wide signs that the game's menu has no room for (#6468), and a
// screenshot sent again after its answer was lost (#6430). Made-up players only.
import { expect, test } from "@playwright/test";

import { clearRewards, clickUntil, runId } from "../flows/helpers";
import { signIn } from "../two-step/kit";
import { centre } from "./forum-kit";
import { pressToOpen, type Screen, SLOW, type Width } from "./kit";
import { countMine, loseNextAnswer, UNKNOWN, walk } from "./lost-answer";
import { drawPicture, startPictureStore } from "./picture-store";

/** Demo players of no other walk here: a player may send five pictures a day. */
const PLAYERS: Record<Width, string> = { desktop: "u36", phone: "u32" };
const PRESETS = "/api/inventory/loadout/presets";
const SUBMISSIONS = "/api/gallery/submissions";
const FORM = "Send a screenshot or video";
/** 3 bytes each, and the game's menu has room for 63. */
const WIDE = "亀";
const FULL = WIDE.repeat(21);
const COPY = `${WIDE.repeat(20)} 2`;
const TOO_LONG =
	"This name takes more room than the game's menu has. Use a shorter one.";

interface Presets {
	presets: { classes: number[]; name: string }[];
}

// Both tests write as the same players.
test.describe.configure({ mode: "default" });

async function become({ api, context }: Screen, width: Width) {
	await signIn(context, PLAYERS[width]);
	await clearRewards(api);
}

walk(
	"a preset name of wide signs fits the game's menu (#6468)",
	"user",
	async (screen, width) => {
		const { api, page, press, shoot } = screen;
		await become(screen, width);
		await page.goto("/loadout");
		const more = page.getByRole("button", { name: /^More for / });
		// A menu on a desktop, a sheet with buttons on a phone.
		const item = (name: string) =>
			page.getByRole(width === "phone" ? "button" : "menuitem", { name });
		const settings = page.getByRole("dialog").filter({
			hasText: "Use it by itself on",
		});
		const field = settings.getByLabel("Name", { exact: true });
		const save = settings.getByRole("button", { exact: true, name: "Save" });
		const title = (name: string) => page.getByRole("heading", { name });

		// One sign too many: the reason, and the name stays to be made shorter.
		await expect(more).toBeVisible(SLOW);
		await clickUntil(more, item("Name and classes"));
		await press(item("Name and classes"));
		await field.fill(FULL + WIDE);
		await press(save);
		await expect(page.getByText(TOO_LONG).first()).toBeVisible(SLOW);
		await expect(field).toHaveValue(FULL + WIDE);
		await shoot("6468-too-long");
		await field.fill(FULL);
		await press(save);
		await expect(settings).toBeHidden(SLOW);
		await expect(title(FULL)).toBeVisible(SLOW);

		// The name of its copy is cut to fit, so the copy can be saved too.
		await clickUntil(more, item("Duplicate"));
		await press(item("Duplicate"));
		await expect(title(COPY)).toBeVisible(SLOW);
		await clickUntil(more, item("Name and classes"));
		await press(item("Name and classes"));
		await expect(field).toHaveValue(COPY);
		await press(settings.getByRole("button", { exact: true, name: "Scout" }));
		await shoot("6468-copy");
		await press(save);
		await expect(settings).toBeHidden(SLOW);
		const { body } = await api.get<Presets>(PRESETS);
		expect(body.presets.find(({ name }) => name === COPY)?.classes).toEqual([
			1,
		]);
	}
);

walk(
	"a screenshot sent again after a lost answer goes through once (#6430)",
	"user",
	async (screen, width) => {
		const { api, page, press, shoot } = screen;
		const store = await startPictureStore();
		try {
			await become(screen, width);
			const caption = `Last wave on Mannhattan ${runId()}`;
			await page.goto("/weare");
			const dialog = page.getByRole("dialog", { name: FORM });
			await pressToOpen(
				screen,
				page.getByRole("button", { name: FORM }),
				dialog
			);
			await dialog.locator('input[type="file"]').setInputFiles({
				buffer: drawPicture(caption),
				mimeType: "image/png",
				name: "20250121193411_1.png",
			});
			await dialog.getByLabel("Caption").fill(caption);
			const send = dialog.getByRole("button", { name: "Send for review" });
			await expect(send).toBeEnabled(SLOW);

			// The server has the picture, and the page does not know.
			await loseNextAnswer(page, SUBMISSIONS);
			await press(send);
			const unknown = page.getByText(UNKNOWN).first();
			await expect(unknown).toBeVisible(SLOW);
			await centre(unknown);
			await shoot("6430-no-answer");
			expect(await countMine(api, `${SUBMISSIONS}/mine`, caption)).toBe(1);

			// The same press again gets the first answer, and sends no second one.
			await press(send);
			const mine = page.getByRole("dialog", { name: "My submissions" });
			await expect(mine.getByText(caption)).toBeVisible(SLOW);
			await shoot("6430-sent-once");
			expect(await countMine(api, `${SUBMISSIONS}/mine`, caption)).toBe(1);
		} finally {
			await store.close();
		}
	}
);
