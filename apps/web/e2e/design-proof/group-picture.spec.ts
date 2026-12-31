// The name and picture of a group whose answer is lost, while a friend gives
// the group another name (#5315), on a desktop and a phone, with pictures. It
// is here because picture uploads are on in this suite. Made-up players only.
import { expect } from "@playwright/test";

import { runId } from "../flows/helpers";
import { pressToOpen, SLOW, write } from "../social-proof/kit";
import { loseNextAnswer, UNKNOWN, walk } from "../social-proof/lost-answer";
import { otherPlayer } from "../social-proof/other-player";
import {
	drawPicture,
	MEDIA,
	startPictureStore,
} from "../social-proof/picture-store";

const GROUPS = "/api/social/group-chats";
const UPLOADS = "/api/media/uploads";

walk(
	"a group keeps its new name and the picture whose answer was lost",
	"user",
	async (screen, width) => {
		const { api, page, press } = screen;
		const friend = await otherPlayer(screen, "user2");
		const run = runId();
		const { added, id } = await write<{ added: string[]; id: string }>(
			api,
			"POST",
			GROUPS,
			{ name: `Tour ${run}`, players: [friend.profile.steamId] }
		);
		expect(added).toContain(friend.profile.steamId);
		const chat = `${GROUPS}/${id}`;
		const card = async () =>
			(await api.get<{ chat: { name: string; picture: string | null } }>(chat))
				.body.chat;
		const store = await startPictureStore();
		try {
			await page.route(`${MEDIA}/uploads/**`, (route) => {
				const key = new URL(route.request().url()).pathname.slice(1);
				const body = store.open(key);
				return body
					? route.fulfill({ body, contentType: "image/webp" })
					: route.fulfill({ status: 404 });
			});
			const deleted: string[] = [];
			page.on("request", (request) => {
				if (request.method() === "DELETE" && request.url().includes(UPLOADS)) {
					deleted.push(request.url());
				}
			});
			await page.goto(`/messages/group/${id}`);
			const row =
				width === "phone"
					? page
							.getByRole("dialog", { name: "Group" })
							.getByRole("button", { exact: true, name: "Name and picture" })
					: page.getByRole("menuitem", {
							exact: true,
							name: "Name and picture",
						});
			await pressToOpen(
				screen,
				page.getByRole("button", { name: "Chat options" }),
				row
			);
			await press(row);
			const dialog = page.getByRole("dialog", { name: "Name and picture" });
			const name = dialog.getByLabel("Name", { exact: true });
			await expect(name).toHaveValue(`Tour ${run}`, SLOW);

			// The friend gives the group another name meanwhile.
			const renamed = `Night tour ${run}`;
			await write(friend.api, "PATCH", chat, { name: renamed });
			await expect(name).toHaveValue(renamed, SLOW);

			await dialog.locator('input[type="file"]').setInputFiles({
				buffer: drawPicture(`${run} ${width}`),
				mimeType: "image/png",
				name: "tour.png",
			});
			await expect(
				dialog.getByRole("button", { name: "Remove the picture" })
			).toBeEnabled(SLOW);
			await loseNextAnswer(page, chat, "PATCH");
			const asked = page.waitForRequest(
				(request) =>
					request.method() === "PATCH" &&
					new URL(request.url()).pathname === chat
			);
			const save = dialog.getByRole("button", { exact: true, name: "Save" });
			await press(save);
			expect(Object.keys((await asked).postDataJSON())).toEqual(["pictureId"]);
			await expect(page.getByText(UNKNOWN).first()).toBeVisible(SLOW);
			await screen.shoot("5315-no-answer");

			await press(dialog.getByRole("button", { exact: true, name: "Cancel" }));
			await expect(dialog).toBeHidden(SLOW);
			// Long enough for a delete that must not come.
			await page.waitForTimeout(3000);
			const { name: kept, picture } = await card();
			expect(kept).toBe(renamed);
			const key = new URL(picture ?? "").pathname.slice(1);
			expect(store.open(key), "the picture is still stored").toBeDefined();
			expect(deleted).toEqual([]);
			await screen.shoot("5315-saved");
		} finally {
			await store.close();
		}
	}
);
