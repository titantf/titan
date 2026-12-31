// Server boosts (#429) in the browser: a Titan+ member places a boost, the
// server's level (#6311) is on the server list and the server's page, it comes
// off again and waits its 7 days; on a phone the levels and the server to pick
// open in the drawer; staff take one off with a reason; a player without Titan+
// sees the way to it.
import { expect, type Page, test } from "@playwright/test";

import { quietNetwork } from "../quiet-network";
import { inDatabase } from "../two-step/kit";
import { type Api, clearRewards, clickUntil, openSession } from "./helpers";

test.describe.configure({ mode: "serial" });

const PAGE = "/servers/boosts";
const PHONE = { height: 844, width: 390 };
/** The demo player behind the "mod" session: Titan+ from the seed. */
const MEMBER = "u04";
const NO_BOOSTS = `
	await db.ServerBoostModel.deleteMany({ userId: user._id });
`;
const BADGE = "Level 1 +20% XP";
const TOLD = { timeout: 15_000 };

interface Mine {
	boosts: { freeAt: string | null; server: { id: string } | null }[];
	plus: boolean;
	servers: { id: string; name: string; region: string }[];
}

const mine = async (api: Api) => {
	const { body, status } = await api.get<Mine>("/api/servers/boosts/me");
	expect(status).toBe(200);
	return body;
};
/** The servers this member's two boosts are on. */
const placed = async (api: Api) =>
	(await mine(api)).boosts.map((boost) => boost.server?.id ?? null);

/** One of the member's two boosts, on the Boosts page. */
const slot = (page: Page, number: 1 | 2) =>
	page.getByRole("listitem").filter({ hasText: `Boost ${number}` });

async function open(page: Page, path: string) {
	await page.goto(path);
	await quietNetwork(page, 5000);
}

test.beforeEach(() => {
	inDatabase("clear the boosts", NO_BOOSTS, { KEY: MEMBER });
});

test("a boost is placed, shows on the list and the server, and comes off", async ({
	browser,
}) => {
	const { api, context, monitor, page } = await openSession(browser, "mod");
	await clearRewards(api);
	const { plus, servers } = await mine(api);
	expect(plus).toBe(true);
	const [server] = servers;
	if (!server) {
		throw new Error("the demo site lists no server");
	}

	await open(page, PAGE);
	await expect(slot(page, 1)).toContainText("Ready to place.");
	const dialog = page.getByRole("alertdialog");
	await clickUntil(
		slot(page, 1).getByRole("button", { name: "Place boost" }),
		dialog
	);
	await expect(dialog).toContainText("Which server gets boost 1?");
	const confirm = dialog.getByRole("button", { name: "Place boost" });
	await expect(confirm).toBeDisabled();
	await dialog.getByRole("combobox", { name: "Server" }).click();
	await page
		.getByRole("option")
		.filter({ hasText: server.name })
		.first()
		.click();
	await confirm.click();
	await expect(page.getByText("Boost placed", { exact: true })).toBeVisible(
		TOLD
	);
	await expect(slot(page, 1)).toContainText("You can place it again in");
	const [on] = await placed(api);
	expect(on).toBeTruthy();
	await expect(
		page.locator(`section[aria-labelledby="boosted-title"] a[href$="${on}"]`)
	).toBeVisible(TOLD);
	await expect(
		page.getByText("3 more boosts for Level 2").first()
	).toBeVisible();

	// Everyone sees it: the server list, and the server's own page.
	await open(page, "/servers");
	await expect(
		page.getByRole("region", { name: "Servers" }).getByText(BADGE).first()
	).toBeVisible(TOLD);
	await open(page, `/servers/${on}`);
	await expect(page.getByText(BADGE).first()).toBeVisible(TOLD);
	await expect(page.getByText("+20% XP for everyone here,")).toBeVisible();
	// The levels are on the page itself where there is room, this one marked.
	await expect(page.locator('li[aria-current="step"]')).toContainText(
		"Level 1"
	);

	// Off again: the 7 days keep running.
	await open(page, PAGE);
	const takeOff = page.getByRole("alertdialog");
	await clickUntil(
		slot(page, 1).getByRole("button", { name: "Take off" }),
		takeOff
	);
	await expect(takeOff).toContainText("Take your boost off");
	await takeOff.getByRole("button", { name: "Take it off" }).click();
	await expect(page.getByText("Boost taken off", { exact: true })).toBeVisible(
		TOLD
	);
	await expect(slot(page, 1)).toContainText("Not on a server");
	await expect(
		slot(page, 1).getByRole("button", { name: "Place boost" })
	).toHaveCount(0);
	expect(await placed(api)).toEqual([null, null]);
	await open(page, `/servers/${on}`);
	await expect(page.getByText("Nobody boosts this server now.")).toBeVisible(
		TOLD
	);
	await expect(page.getByText(BADGE)).toHaveCount(0);
	expect(monitor.hydration).toEqual([]);
	await context.close();
});

test("on a phone the server's link and the drawer both pick a server", async ({
	browser,
}) => {
	const { api, context, page } = await openSession(browser, "mod", {
		touch: true,
	});
	await page.setViewportSize(PHONE);
	await clearRewards(api);
	const { servers } = await mine(api);
	const [first] = servers;
	const other = servers.find(({ name }) => name !== first?.name);
	if (!(first && other)) {
		throw new Error("the demo site lists fewer than two servers");
	}

	// What the levels give opens in the drawer, at most half the screen high.
	await open(page, `/servers/${first.id}`);
	const levels = page.getByRole("dialog", { name: "Server levels" });
	await clickUntil(
		page.getByRole("button", { name: "What each level gives" }),
		levels
	);
	await expect(levels.getByText("Level 3", { exact: true })).toBeAttached();
	const drawer = await levels.boundingBox();
	expect(drawer?.height).toBeLessThanOrEqual(PHONE.height / 2 + 1);
	await page.keyboard.press("Escape");
	await expect(levels).toHaveCount(0);

	// "Boost this server" on the server's page: it is picked already.
	await page.getByRole("button", { name: "Boost this server" }).tap();
	await page.waitForURL(`**${PAGE}?server=${first.id}`);
	await quietNetwork(page, 5000);
	const place = slot(page, 2).getByRole("button", { name: "Place boost" });
	const box = await place.boundingBox();
	expect(box?.height).toBeGreaterThanOrEqual(44);
	const dialog = page.getByRole("alertdialog");
	await clickUntil(place, dialog);
	const select = dialog.getByRole("combobox", { name: "Server" });
	await expect(select).toContainText(first.name);

	// Another one, from the drawer.
	await select.tap();
	await page.getByRole("option").filter({ hasText: other.name }).first().tap();
	await expect(select).toContainText(other.name);
	await dialog.getByRole("button", { name: "Place boost" }).tap();
	await expect(page.getByText("Boost placed", { exact: true })).toBeVisible(
		TOLD
	);
	await expect(slot(page, 2)).toContainText(other.name);
	const [one, two] = await placed(api);
	expect(one).toBeNull();
	expect(two).toBeTruthy();
	// Nothing sticks out of the phone's screen.
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - window.innerWidth
		)
	).toBeLessThanOrEqual(0);
	await context.close();
});

test("staff remove a boost, with a reason", async ({ browser }) => {
	const member = await openSession(browser, "mod");
	const [server] = (await mine(member.api)).servers;
	const set = await member.api.send("PUT", "/api/servers/boosts/slots/1", {
		serverId: server?.id,
	});
	expect(set.status).toBe(200);

	const { api, context, page } = await openSession(browser, "admin");
	await clearRewards(api);
	await open(page, PAGE);
	const dialog = page.getByRole("dialog", { name: "Remove this boost?" });
	await clickUntil(
		page.getByRole("button", { name: /^Remove the boost of / }).first(),
		dialog
	);
	const remove = dialog.getByRole("button", { name: "Remove boost" });
	await remove.click();
	await expect(
		dialog.getByText("Give a reason for the audit log.")
	).toBeVisible();
	await dialog.getByLabel("Reason").fill("A test of the boosts page");
	await remove.click();
	await expect(page.getByText("Boost removed", { exact: true })).toBeVisible(
		TOLD
	);
	await expect(page.getByText("No boosted servers right now")).toBeVisible(
		TOLD
	);
	expect(await placed(member.api)).toEqual([null, null]);
	await context.close();
});

test("without Titan+ the page shows the way to it", async ({ browser }) => {
	const { api, context, page } = await openSession(browser, "user");
	await clearRewards(api);
	const { plus, servers } = await mine(api);
	expect(plus).toBe(false);
	await open(page, PAGE);
	await expect(page.getByText("Boosts come with Titan+")).toBeVisible();
	const refused = await api.send("PUT", "/api/servers/boosts/slots/1", {
		serverId: servers[0]?.id ?? "0".repeat(24),
	});
	expect(refused.status).toBe(403);
	await context.close();
});
