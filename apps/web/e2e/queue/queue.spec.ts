// The server queue (#510), as two demo players see it: one on a desktop and
// one on a phone wait for a playlist that is short of players, the second one
// completes the game, both get a place on the same server, a refresh keeps
// it, "Not now" gives it back, and the queue ends once the server reports the
// player. Then a party of two does the same together (#2202): invite, ready
// up, one server, also on the member's second device, and still a party after.
// The game server is a demo one registered here and speaks through the
// plugin's heartbeat; no game starts. It leaves that server behind, so it runs
// alone and is no part of a full run.
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { BASE_URL, SCREENSHOT_DIR } from "../env";
import { forceTheme } from "../fixtures";
import {
	type Api,
	clearRewards,
	me,
	openSession,
	type Session,
} from "../flows/helpers";

const SHOTS = join(SCREENSHOT_DIR, "queue");
const DESKTOP = { height: 900, width: 1440 };
const IPAD = { height: 1180, width: 820 };
const PHONE = { height: 844, width: 390 };
const PLAYLIST = "Queue Walk";
const PARTY_PLAYLIST = "Party Walk";
const PARTY = "/api/servers/party";
const TARGETS = "/api/servers/interested/targets";
const PICK_KEY = "titan.play.playlist";
/** Three strangers play; a game needs five. */
const STRANGERS = [1, 2, 3].map((n) => `7656119890000000${n}`);
const ONE_MORE = /^1 more player to start/;
const KEPT = /your place is kept for/;
const READY = /is ready$/;
const MORE = /^More for /;

const bar = (page: Page) => page.getByRole("region", { name: "Server queue" });
const card = (page: Page, playlist = PLAYLIST) =>
	page.getByRole("region", { name: `Play ${playlist}` });
const panel = (page: Page) => page.locator("[data-party-panel]");

const queue = async (api: Api) =>
	(
		await api.get<{ match: { connectUrl: string } | null; state: string }>(
			"/api/servers/queue"
		)
	).body;

/** A page answers presses a moment after it shows: press until it does. */
async function pressUntil(press: () => Promise<void>, shows: Locator) {
	await expect(async () => {
		if (!(await shows.isVisible())) {
			await press();
		}
		await expect(shows).toBeVisible({ timeout: 5000 });
	}).toPass({ timeout: 45_000 });
}

async function shoot(page: Page, name: string) {
	await page.waitForTimeout(600);
	await page.screenshot({
		animations: "disabled",
		path: join(SHOTS, `${name}.png`),
	});
}

/** A demo game server; the answer says who is on it, as the plugin does. */
async function gameServer(staff: Session, playlist = PLAYLIST) {
	const made = await staff.api.send<{ token: string }>(
		"POST",
		"/api/servers/admin/registry",
		{ address: `203.0.113.51:${27_100 + (Date.now() % 800)}`, region: "SEA" }
	);
	expect(made.status, JSON.stringify(made.body)).toBe(201);
	return async (steamIds: string[]) => {
		const res = await staff.context.request.post("/api/game/v1/heartbeat", {
			data: {
				hostname: `${playlist} #1`,
				map: "cp_dustbowl",
				playerList: steamIds.map((steamId) => ({
					class: 3,
					sessionTime: 60,
					steamId,
					team: 2,
				})),
				players: steamIds.length,
				slots: 24,
			},
			headers: { authorization: `Bearer ${made.body.token}`, origin: BASE_URL },
		});
		expect(res.status(), await res.text()).toBe(200);
	};
}

/** The Play page with the playlist on the stage (the list is kept a minute). */
async function openPlay(
	{ api, page }: Session,
	size: typeof DESKTOP,
	playlist = PLAYLIST
) {
	await page.setViewportSize(size);
	await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [
		PICK_KEY,
		playlist.toLowerCase().replace(" ", "-"),
	] as const);
	await clearRewards(api);
	await forceTheme(page, "dark");
	await expect(async () => {
		await page.goto("/servers");
		await expect(card(page, playlist)).toBeVisible({ timeout: 10_000 });
	}).toPass({ timeout: 120_000 });
}

// One after the other: both use the same two players.
test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
	mkdirSync(SHOTS, { recursive: true });
});

test("two players queue, get one server and connect (#510)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	// Nothing here may ever touch a real server: a local site, a seeded one.
	expect(["127.0.0.1", "localhost"]).toContain(new URL(BASE_URL).hostname);
	const staff = await openSession(browser, "admin");
	const desktop = await openSession(browser, "user");
	const phone = await openSession(browser, "user2", { touch: true });
	const report = await gameServer(staff);
	const button = (on: Locator, name: string) =>
		on.getByRole("button", { name });

	await report(STRANGERS);
	await openPlay(desktop, DESKTOP);
	await openPlay(phone, PHONE);

	// 1. The first player waits, also on another page and after a refresh.
	await report(STRANGERS);
	await button(card(desktop.page), "Join queue").click();
	await expect(bar(desktop.page).getByText(ONE_MORE)).toBeVisible();
	await expect(button(card(desktop.page), "Leave queue")).toBeVisible();
	await shoot(desktop.page, "01-waiting-desktop");
	await desktop.page.goto("/inventory");
	await expect(bar(desktop.page).getByText(ONE_MORE)).toBeVisible({
		timeout: 30_000,
	});
	expect((await queue(desktop.api)).state).toBe("waiting");

	// 2. The second one completes the game: both get the same server.
	await button(card(phone.page), "Join queue").tap();
	await expect(bar(phone.page).getByText(READY)).toBeVisible();
	await shoot(phone.page, "02-ready-phone");
	await expect(bar(desktop.page).getByText(READY)).toBeVisible({
		timeout: 30_000,
	});
	await shoot(desktop.page, "03-ready-desktop");
	const [mine, theirs] = await Promise.all([
		queue(desktop.api),
		queue(phone.api),
	]);
	expect(mine.match?.connectUrl).toContain("203.0.113.51:");
	expect(mine.match?.connectUrl).toBe(theirs.match?.connectUrl);

	// 3. One says no: the place is free and the bar is gone.
	await button(bar(phone.page), "Not now").tap();
	await expect(bar(phone.page)).toBeHidden();
	expect((await queue(phone.api)).state).toBe("idle");

	// 4. The other one is connected by itself, once: a refresh keeps the place.
	await expect(bar(desktop.page).getByText(KEPT)).toBeVisible({
		timeout: 30_000,
	});
	await shoot(desktop.page, "04-connecting-desktop");
	await desktop.page.reload();
	await expect(bar(desktop.page).getByText(KEPT)).toBeVisible({
		timeout: 30_000,
	});

	// 5. The server reports the player: the queue is done.
	const { profile } = await me(desktop.api);
	await report([...STRANGERS, profile.steamId]);
	await expect(bar(desktop.page)).toBeHidden({ timeout: 30_000 });
	expect((await queue(desktop.api)).state).toBe("idle");

	await Promise.all(
		[staff, desktop, phone].map((session) => session.context.close())
	);
});

interface PickAnswer {
	items: { title: string }[];
}

interface PartyAnswer {
	party: { id: string; members: { ready: boolean }[] } | null;
}

test("a party readies up, queues and gets one server together (#2202)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	expect(["127.0.0.1", "localhost"]).toContain(new URL(BASE_URL).hostname);
	const staff = await openSession(browser, "admin");
	const leader = await openSession(browser, "user");
	const member = await openSession(browser, "user2", { touch: true });
	const second = await openSession(browser, "user2", { touch: true });
	const report = await gameServer(staff, PARTY_PLAYLIST);
	const partyOf = async ({ api }: Session) =>
		(await api.get<PartyAnswer>(PARTY)).body.party;
	const slow = { timeout: 30_000 };
	await Promise.all(
		[leader, member].map(({ api }) => api.send("POST", `${PARTY}/leave`))
	);

	// 1. The leader starts a party and picks the playlist.
	await report(STRANGERS);
	// The server keeps the list of everything to pick for half a minute.
	await expect(async () => {
		const { body } = await leader.api.get<PickAnswer>(TARGETS);
		expect(body.items.map(({ title }) => title)).toContain(PARTY_PLAYLIST);
	}).toPass({ timeout: 90_000 });
	await openPlay(leader, DESKTOP, PARTY_PLAYLIST);
	const mine = panel(leader.page);
	const pick = mine.getByRole("button", { name: "Pick what to play" });
	const startParty = leader.page.getByRole("button", { name: "Start a party" });
	await pressUntil(() => startParty.first().click(), pick);
	await pick.click();
	const picker = leader.page.getByRole("dialog", { name: "Pick what to play" });
	await picker.getByRole("searchbox").fill(PARTY_PLAYLIST);
	await picker.getByRole("button", { name: PARTY_PLAYLIST }).click();
	await expect(mine.getByRole("heading", { name: PARTY_PLAYLIST })).toBeVisible(
		slow
	);

	// 2. The invited player joins from the Play page of an iPad.
	const guest = await me(member.api);
	const sent = await leader.api.send("POST", `${PARTY}/invites`, {
		steamId: guest.profile.steamId,
	});
	expect(sent.status, JSON.stringify(sent.body)).toBe(200);
	await openPlay(member, IPAD, PARTY_PLAYLIST);
	const joinParty = member.page
		.getByRole("list", { name: "Invites to a party" })
		.getByRole("button", { name: "Join party" });
	const theirs = panel(member.page);
	const readyUp = theirs.getByRole("button", { name: "Ready up" });
	await pressUntil(() => joinParty.tap(), readyUp);
	await readyUp.scrollIntoViewIfNeeded();
	await shoot(member.page, "05-party-joined-ipad");

	// 3. The leader waits for them, on every device they are ready with.
	const start = mine.getByRole("button", { exact: true, name: "Queue" });
	await expect(start).toBeDisabled(slow);
	await readyUp.tap();
	const ready = theirs.getByRole("button", { exact: true, name: "Ready" });
	await expect(ready).toBeVisible(slow);
	await expect(start).toBeEnabled(slow);
	await start.scrollIntoViewIfNeeded();
	await shoot(leader.page, "06-party-ready-desktop");
	// What the leader can do with a member stays closed until it is pressed.
	const lead = leader.page.getByRole("menuitem", { name: "Make leader" });
	await expect(lead).toHaveCount(0);
	await mine.getByRole("button", { name: MORE }).click();
	await expect(lead).toBeVisible();
	await leader.page.keyboard.press("Escape");
	await expect(lead).toHaveCount(0);
	await member.page.reload();
	await expect(ready).toBeVisible(slow);
	// Another page, Back and Forward: still in the party, still ready.
	const partyBar = member.page.getByRole("button", { name: "Open your party" });
	await member.page.goto("/inventory");
	await expect(partyBar).toBeVisible(slow);
	await member.page.goBack();
	await expect(ready).toBeVisible(slow);
	await member.page.goForward();
	await expect(partyBar).toBeVisible(slow);
	await member.page.goBack();
	await expect(ready).toBeVisible(slow);
	await expect(start).toBeEnabled(slow);
	await second.page.setViewportSize(PHONE);
	await clearRewards(second.api);
	await forceTheme(second.page, "dark");
	await second.page.goto("/inventory");
	await expect(
		second.page.getByRole("button", { name: "Open your party" })
	).toBeVisible(slow);
	await expect(
		second.page.getByRole("button", { name: "Ready up" })
	).toBeHidden();
	await shoot(second.page, "07-party-bar-phone");

	// 4. One press of the leader: a place for both, on the same server.
	await report(STRANGERS);
	await start.click();
	await Promise.all(
		[leader, member, second].map(({ page }) =>
			expect(bar(page).getByText(READY)).toBeVisible(slow)
		)
	);
	await shoot(leader.page, "08-party-server-desktop");
	await shoot(member.page, "09-party-server-ipad");
	await shoot(second.page, "10-party-server-phone");
	const [first, other] = await Promise.all([
		queue(leader.api),
		queue(member.api),
	]);
	expect(first.match?.connectUrl).toContain("203.0.113.51:");
	expect(first.match?.connectUrl).toBe(other.match?.connectUrl);
	await member.page.reload();
	await expect(bar(member.page).getByText(READY)).toBeVisible(slow);

	// 5. Both are on the server: the wait is over, the party is not.
	const { profile } = await me(leader.api);
	await report([...STRANGERS, profile.steamId, guest.profile.steamId]);
	await Promise.all(
		[leader, member].map(({ page }) => expect(bar(page)).toBeHidden(slow))
	);
	const kept = await partyOf(leader);
	expect(kept?.members).toHaveLength(2);
	expect((await partyOf(member))?.id).toBe(kept?.id);

	await member.api.send("POST", `${PARTY}/leave`);
	await leader.api.send("POST", `${PARTY}/leave`);
	await Promise.all(
		[staff, leader, member, second].map((session) => session.context.close())
	);
});
