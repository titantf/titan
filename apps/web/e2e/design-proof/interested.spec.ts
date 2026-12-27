// "I want to play this" (#1922, #2202) as a demo player sees it: on a server's
// page, on a mission's page, on the Play page's playlist and in its list, who
// wants it, the notice once enough do, its Join button and the way out again.
// The game server is a demo one registered here; this file sends the plugin's
// reports and no game starts.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { BASE_URL, ROLE_USERS } from "../env";
import { clickUntil, me, runId, type Session } from "../flows/helpers";
import { SLOW, write } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { dialogWith, enter, shoot } from "./kit";

test.describe.configure({ mode: "default" });

const KEY = ROLE_USERS.user2;
const MISSION_PAGE = "/leaderboards/missions/mvm_decoy_advanced2";
const NOTICE = "servers.interested";
const PICK_KEY = "titan.play.playlist";
/** The pages keep their list of servers for up to a minute. */
const PATIENCE = { timeout: 120_000 };

/** Nobody is interested in anything: an earlier run may have stopped. */
const START_CLEAN = "await db.ServerInterestModel.deleteMany({});";
/**
 * Four others press before this player: three demo players, and one without a
 * public profile, who is only counted.
 */
const OTHERS_PRESS = `
	const others = await db.UserModel.find({
		steamId: { $in: [20, 21, 22].map((n) => demoSteamId(n)) },
	}).lean();
	const rows = [
		...others.map(({ _id, steamId }) => ({ steamId, userId: _id })),
		{ steamId: "76561198900000021", userId: new db.mongoose.Types.ObjectId() },
	];
	await db.ServerInterestModel.create(
		rows.map((row, n) => ({
			...row,
			createdAt: new Date(Date.now() - n * 60_000),
			expiresAt: new Date(Date.now() + 50 * 60_000),
			target: process.env.TARGET,
		}))
	);
	console.log("pressed=" + rows.length);
`;

interface Notice {
	href: string | null;
	title: string;
	type: string;
}

/** "I want to play this", or "Me too" when somebody wants it already. */
const want = (where: Locator) =>
	where
		.getByRole("button", { name: /^(I want to play this|Me too): / })
		.first();
const imIn = (where: Locator) =>
	where.getByRole("button", { name: /^You're in: / }).first();
const offTheList = (where: Locator) =>
	where.getByRole("button", { name: /^Take me off the list: / }).first();
/** The faces with how many are missing. */
const counted = (where: Locator, count: number, needed: number) =>
	where
		.getByRole("button", { name: `${count} of ${needed} want to play` })
		.first();
const connect = (where: Locator) => where.locator('a[href^="steam://"]');

/** An empty demo server with the mission on, and its plugin's report. */
async function gameServer({ api, context }: Session, name: string) {
	const { server, token } = await write<{
		server: { id: string };
		token: string;
	}>(api, "POST", "/api/servers/admin/registry", {
		address: `203.0.113.53:${27_100 + (Date.now() % 800)}`,
		region: "SEA",
		tags: ["mvm"],
	});
	const report = async () => {
		const res = await context.request.post("/api/game/v1/heartbeat", {
			data: {
				hostname: `${name} #1`,
				map: "mvm_decoy",
				mission: "advanced2",
				playerList: [],
				players: 0,
				slots: 10,
			},
			headers: { authorization: `Bearer ${token}`, origin: BASE_URL },
		});
		expect(res.status(), await res.text()).toBe(200);
	};
	/** Opens the page until it knows the server. */
	const open = (page: Page, path: string, shown: Locator) =>
		expect(async () => {
			await report();
			await page.goto(path);
			await expect(shown).toBeVisible({ timeout: 10_000 });
		}).toPass(PATIENCE);
	return { id: server.id, open };
}

test("players who want the same find each other and join (#1922, #2202)", async ({
	browser,
}) => {
	test.setTimeout(300_000);
	const staff = await enter(browser, "admin");
	const { api, context, page } = await enter(browser, "user2");
	const run = runId();
	const playlist = `Walk ${run}`;
	const player = await me(api);
	inDatabase("start clean", START_CLEAN, { KEY });
	const server = await gameServer(staff, playlist);
	const main = page.getByRole("main").first();

	const notices = async () =>
		(
			await api.get<{ items: Notice[] }>("/api/core/notifications?limit=50")
		).body.items.filter(
			({ title, type }) => type === NOTICE && title.includes(playlist)
		);

	await test.step("a server's page: press, and see who", async () => {
		await server.open(page, `/servers/${server.id}`, want(main));
		await expect(main.getByText("5 players needed")).toBeVisible();
		await shoot(page, "2202-server-empty", want(main));

		await clickUntil(want(main), imIn(main));
		const count = counted(main, 1, 5);
		await expect(count).toBeVisible(SLOW);
		await shoot(page, "2202-server-mine", imIn(main));

		const who = dialogWith(page, "Who wants to play");
		await clickUntil(count, who);
		await expect(
			who.getByRole("link", { name: player.user.name })
		).toBeVisible();
		await shoot(page, "2202-who");
		await page.keyboard.press("Escape");
		await expect(who).toBeHidden();
	});

	await test.step("a mission's page has it too, for a full team", async () => {
		await server.open(page, MISSION_PAGE, want(main));
		await clickUntil(want(main), imIn(main));
		await expect(counted(main, 1, 6)).toBeVisible(SLOW);
		await shoot(page, "2202-mission", imIn(main));
	});

	const card = page.getByRole("region", { name: `Play ${playlist}` });
	const list = page.getByRole("region", { name: "Who wants to play" });
	const row = list.getByRole("listitem").filter({ hasText: playlist });
	await test.step("a playlist: the fifth player completes it", async () => {
		const key = `walk-${run}`;
		inDatabase("four others press", OTHERS_PRESS, {
			KEY,
			TARGET: `mode:${key}`,
		});
		await page.addInitScript(
			([name, value]) => localStorage.setItem(name, value),
			[PICK_KEY, key] as const
		);
		await server.open(page, "/servers", card);
		await expect(counted(card, 4, 5)).toBeVisible(SLOW);
		await expect(counted(row, 4, 5)).toBeVisible(SLOW);
		await shoot(page, "2202-list", list);
		expect(await notices()).toEqual([]);

		// The row in the list and the card on top are one: a press shows on both.
		await clickUntil(want(row), offTheList(row));
		await expect(offTheList(card)).toBeVisible(SLOW);
		await expect(card.getByText("Enough players")).toBeVisible(SLOW);
		await shoot(page, "2202-list-full", list);

		const who = dialogWith(page, "Who wants to play");
		await clickUntil(counted(row, 5, 5), who);
		await expect(who.getByText("And 1 private profile.")).toBeVisible();
		await shoot(page, "2202-who-full");
		await page.keyboard.press("Escape");
		await expect(who).toBeHidden();
	});

	await test.step("the list filters by kind and keeps it", async () => {
		await list.getByRole("button", { name: /^Missions/ }).click();
		await expect(row).toHaveCount(0);
		await page.reload();
		await expect(
			list.getByRole("button", { name: /^Missions/ })
		).toHaveAttribute("aria-pressed", "true");
		await list.getByRole("button", { name: /^All/ }).click();
		await expect(row).toBeVisible(SLOW);
	});

	await test.step("one notice, with Join on it", async () => {
		const [notice, ...more] = await notices();
		expect(more).toEqual([]);
		expect(notice?.title).toBe(`Enough players for ${playlist}`);
		await page.goto("/notifications");
		const line = main.getByText(notice?.title ?? "").first();
		await expect(line).toBeVisible(SLOW);
		await expect(connect(main).first()).toBeVisible(SLOW);
		await shoot(page, "2202-notice", line);

		// The notice itself opens the Play page with Join on top.
		const banner = page.getByRole("region", { name: `Join ${playlist}` });
		await server.open(page, notice?.href ?? "", banner);
		await expect(connect(banner)).toBeVisible(SLOW);
		await shoot(page, "2202-banner", banner);
	});

	await test.step("and the player can end it", async () => {
		await clickUntil(offTheList(row), want(row));
		await expect(counted(row, 4, 5)).toBeVisible(SLOW);
		// Switching it off tells nobody.
		expect(await notices()).toHaveLength(1);
	});

	inDatabase("tidy up", START_CLEAN, { KEY });
	await Promise.all([staff.context.close(), context.close()]);
});
