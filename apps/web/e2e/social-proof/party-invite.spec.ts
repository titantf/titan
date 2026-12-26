// Parties (titantf/titan#2202, #494) on a desktop and a phone: a player starts
// a party and invites another one, who gets a notification with "Join party"
// and is in the same party with one press. The game server the invited player
// is on gets the invite once.
import { expect, type Locator, test } from "@playwright/test";

import { BASE_URL, ROLE_USERS } from "../env";
import { type Api, me, openSession, runId } from "../flows/helpers";
import { inDatabase } from "../two-step/kit";
import {
	expectPlace,
	onlyLocal,
	openScreen,
	pressToOpen,
	type Screen,
	SLOW,
	write,
} from "./kit";

/** The leader invites one player from a desktop and one from a phone. */
const WALKS = [
	{ role: "user2", width: "desktop" },
	{ role: "modNew", width: "phone" },
] as const;

/** The player of KEY joined the server SERVER_ID a moment ago. */
const JOIN_SERVER = `
	const now = new Date();
	await db.GamePresenceModel.updateOne(
		{ installId: "e2e-party", sessionId: "e2e-party:" + process.env.SERVER_ID },
		{
			$set: {
				endedAt: null,
				lastSeenAt: now,
				serverId: process.env.SERVER_ID,
				steamId: user.steamId,
				userId: user._id,
			},
			$setOnInsert: { startedAt: now },
		},
		{ upsert: true }
	);
`;

interface Notice {
	actor: { steamId: string } | null;
	message: string;
	partyId?: string;
	read: boolean;
	type: string;
}
interface Revs {
	notices?: { data: unknown; kind: string; steamId: string }[];
}
interface State {
	party: {
		id: string;
		leading: boolean;
		members: { ready: boolean; steamId: string }[];
	} | null;
}

const PARTY = "/api/servers/party";
const OPEN_PARTY = /^Open your party/;
const OPEN_PLACE = /Open place/;

/** The party the player is in, which has to be there. */
async function partyOf(api: Api): Promise<NonNullable<State["party"]>> {
	const res = await api.get<State>(PARTY);
	expect(res.status).toBe(200);
	if (!res.body.party) {
		throw new Error("in no party");
	}
	return res.body.party;
}

/** The invites to the party among a player's notifications. */
async function invites(api: Api, id: string): Promise<Notice[]> {
	const res = await api.get<{ items: Notice[] }>("/api/core/notifications");
	expect(res.status).toBe(200);
	return res.body.items.filter(
		({ partyId, type }) => type === "party.invite" && partyId === id
	);
}

/**
 * Behind an open place: a dialog over the page on a desktop, the invite part
 * of the bar's drawer on a phone.
 */
async function openInvite(
	screen: Screen,
	width: "desktop" | "phone"
): Promise<Locator> {
	const { page } = screen;
	if (width === "desktop") {
		const dialog = page.getByRole("dialog", { name: "Invite to your party" });
		await pressToOpen(
			screen,
			page
				.locator("[data-party-panel]")
				.getByRole("button", { name: OPEN_PLACE })
				.first(),
			dialog
		);
		return dialog;
	}
	const drawer = page.getByRole("dialog");
	const places = drawer.filter({ hasText: "Open place" });
	await pressToOpen(
		screen,
		page.getByRole("button", { name: OPEN_PARTY }),
		places
	);
	await screen.shoot("party-drawer");
	const invite = drawer.filter({ hasText: "Copy code" });
	await pressToOpen(
		screen,
		places.getByRole("button", { name: OPEN_PLACE }).first(),
		invite
	);
	return invite;
}

test("a party invite reaches the player, who joins with one press (#2202)", async ({
	browser,
	request,
}) => {
	test.setTimeout(300_000);
	onlyLocal();
	const run = runId();
	const admin = await openSession(browser, "admin");

	// 1. The invited player is on a game server, a new one of this test only.
	const { server, token } = await write<{
		server: { id: string };
		token: string;
	}>(admin.api, "POST", "/api/servers/admin/registry", {
		address: `party-${run}.example.com:27015`,
		region: "EU",
	});
	inDatabase("join a server", JOIN_SERVER, {
		KEY: ROLE_USERS.user2,
		SERVER_ID: server.id,
	});

	// 2. The leader starts a party on the Play page.
	const desktop = await openScreen(browser, "user", "desktop");
	const leader = await me(desktop.api);
	await desktop.api.send("POST", `${PARTY}/leave`);
	await desktop.page.goto("/servers");
	await pressToOpen(
		desktop,
		desktop.page.getByRole("button", { name: "Start a party" }).first(),
		desktop.page.locator("[data-party-panel]")
	);
	await desktop.shoot("party-panel");
	const { id, leading } = await partyOf(desktop.api);
	expect(leading).toBe(true);
	await desktop.context.close();

	for (const { role, width } of WALKS) {
		const invited = await openScreen(browser, role, width);
		const guest = await me(invited.api);
		await invited.api.send("POST", `${PARTY}/leave`);

		await test.step(`the leader invites ${role}, ${width}`, async () => {
			const screen = await openScreen(browser, "user", width);
			const { page } = screen;
			await page.goto("/servers");
			const dialog = await openInvite(screen, width);
			await dialog.getByLabel("Recipient").fill(guest.user.name);
			await screen.press(
				dialog.getByRole("button").filter({ hasText: guest.user.name }).first()
			);
			await expectPlace(dialog, width);
			await screen.shoot("party-invite-dialog");
			await screen.press(dialog.getByRole("button", { name: "Send invite" }));
			await expect(
				page.getByText(`Party invite sent to ${guest.user.name}.`).first()
			).toBeVisible(SLOW);

			// A second invite sends nothing.
			await write(screen.api, "POST", `${PARTY}/invites`, {
				steamId: guest.profile.steamId,
			});
			await screen.context.close();
		});

		if (role === "user2") {
			await test.step("the game server gets it once", async () => {
				const ask = async (): Promise<Revs> => {
					const res = await request.post(
						`${BASE_URL}/api/game/v1/players/revs`,
						{
							data: { steamIds: [guest.profile.steamId] },
							headers: { authorization: `Bearer ${token}` },
						}
					);
					expect(res.status()).toBe(200);
					return await res.json();
				};
				const partyNotices = ({ notices = [] }: Revs) =>
					notices.filter(({ kind }) => kind === "party.invite");
				expect(partyNotices(await ask())).toEqual([
					expect.objectContaining({
						data: {
							from: leader.user.name,
							title: `${leader.user.name}'s party`,
						},
						steamId: guest.profile.steamId,
					}),
				]);
				expect(partyNotices(await ask())).toEqual([]);
			});
		}

		await test.step(`${role} sees it and joins, ${width}`, async () => {
			const { api, page } = invited;
			const [notice, ...more] = await invites(api, id);
			expect(more).toEqual([]);
			expect(notice?.read).toBe(false);
			expect(notice?.actor?.steamId).toBe(leader.profile.steamId);
			expect(notice?.message).toBe(
				`${leader.user.name} invited you to their party.`
			);

			await page.goto("/notifications");
			const join = page.getByRole("button", { name: "Join party" }).first();
			await expect(join).toBeVisible(SLOW);
			await join.evaluate((button) =>
				button.scrollIntoView({ block: "center" })
			);
			await invited.shoot("party-invite-notice");

			// One press: in the party, not ready yet, and the button is gone.
			await expect(async () => {
				if (await join.isVisible()) {
					await invited.press(join);
				}
				await expect(join).toBeHidden({ timeout: 5000 });
			}).toPass({ timeout: 45_000 });
			const joined = await partyOf(api);
			expect(joined).toMatchObject({ id, leading: false });
			expect(
				joined.members.find(({ steamId }) => steamId === guest.profile.steamId)
					?.ready
			).toBe(false);

			// The bar is on every page, and the party is the same after a refresh.
			await expect(page.getByRole("button", { name: OPEN_PARTY })).toBeVisible(
				SLOW
			);
			await page.goto("/servers");
			await page.reload();
			await expect(
				page.getByRole("button", { name: "Ready up" }).first()
			).toBeVisible(SLOW);
			await invited.shoot("party-joined");
			await write(api, "POST", `${PARTY}/leave`);
			await invited.context.close();
		});
	}
});
