// What a page keeps, on a desktop and a phone, with pictures: a server's own
// page has the star and the alert switch (#5411), and Orders keeps its tab
// after a refresh and Back (#5413).
import { expect, test } from "@playwright/test";

import { quietNetwork } from "../quiet-network";
import { pressUntil, SLOW, SOON, write } from "./kit";
import { shootAt, walk } from "./lost-answer";

const FAVORITES = "/api/servers/favorites";

interface Favorites {
	items: { seedingAlerts: boolean; serverId: string }[];
}

// Both widths share one player.
test.describe.configure({ mode: "default" });

walk("a server's page has the star and its alert", "user", async (screen) => {
	const { api, page, press } = screen;
	const { body } = await api.get<{ servers: { serverId: string }[] }>(
		"/api/servers"
	);
	const id = body.servers[0]?.serverId;
	expect(id, "the demo site lists no server").toBeTruthy();
	await write(api, "PUT", `/api/servers/${id}/favorite`, { favorited: false });
	const alertNow = async () =>
		(await api.get<Favorites>(FAVORITES)).body.items.find(
			({ serverId }) => serverId === id
		)?.seedingAlerts;

	await page.goto(`/servers/${id}`);
	const main = page.getByRole("main");
	const alert = main.getByRole("switch", {
		name: "Tell me when it starts filling",
	});
	await expect(alert).not.toBeChecked(SLOW);
	await quietNetwork(page, 6000);
	await press(main.getByRole("button", { name: "Add to favourites" }));
	await expect(alert).toBeChecked(SLOW);
	await expect.poll(alertNow, SLOW).toBe(true);
	await shootAt(screen, alert, "5411-alert-on");

	await press(alert);
	await expect.poll(alertNow, SLOW).toBe(false);
	await page.reload();
	await expect(
		main.getByRole("button", { name: "Remove from favourites" })
	).toBeVisible(SLOW);
	await expect(alert).not.toBeChecked();
	await write(api, "PUT", `/api/servers/${id}/favorite`, { favorited: false });
});

walk("Orders keeps its tab", "user", async (screen) => {
	const { page } = screen;
	await page.goto("/orders");
	const main = page.getByRole("main");
	const tab = (name: RegExp) => main.getByRole("tab", { name });
	const open = (name: RegExp) =>
		expect(tab(name)).toHaveAttribute("aria-selected", "true", SOON);
	await expect(tab(/^History/)).toBeVisible(SLOW);
	await pressUntil(screen, tab(/^Pending/), () => open(/^Pending/));
	await expect(page).toHaveURL(/[?&]view=pending/);
	await page.reload();
	await open(/^Pending/);
	await shootAt(screen, tab(/^Pending/), "5413-pending-kept");
	await page.goBack();
	await open(/^History/);
	await page.goForward();
	await open(/^Pending/);
});
