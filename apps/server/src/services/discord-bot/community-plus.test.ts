// The Titan+ Discord role (issue #810), through the real app and a test
// database: every linked subscriber gets it without turning sharing on, it is
// looked at again right after Titan+ ends, and starting or ending Titan+ or
// unlinking Discord on the website makes the member due at once.
// community.test.ts covers the other roles.
import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";

const ROLE = { five: "900000000000000002", plus: "900000000000000003" };

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;
process.env.DISCORD_ROLE_RULES = `level:5=${ROLE.five}, plus=${ROLE.plus}`;
process.env.DISCORD_ACTIVITY_CREDITS = "";

const { call, linkDiscord, steamIds, userIds } = await bootBotApi();
const { BanModel, DiscordRoleStateModel, ProfileModel, UserModel } =
	await import("@hype/db");
const { clearEndedBans } = await import("../admin/ended-bans");
const { withTransaction } = await import("@hype/db/lib/tx");
const { removeStaff, upsertStaff } = await import("../admin/staff");
const { extendPlus, shortenPlus } = await import("../commerce/plus");
const { savePlayerSettings } = await import("../core/player-settings");
const { liftOnSite } = await import("../discord-bans/site");
const { parseRoleRules } = await import("./community-settings");
const { checkRolesOfUserNow } = await import("./role-nudge");
const { dueMembers, recordRoleCheck } = await import("./role-sync");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const setting = parseRoleRules(process.env.DISCORD_ROLE_RULES);
if (!("value" in setting && setting.value)) {
	throw new Error("the test role rules do not parse");
}
const RULES = setting.value;

const DAY = 86_400_000;
const HOUR = 3_600_000;

interface Due {
	enabled: boolean;
	managed: string[];
	members: { discordId: string; roles: string[] }[];
}

const due = async () =>
	(await call("/roles/due", { body: {}, method: "POST" }))
		.body as unknown as Due;
const rolesOf = async (discordId: string) =>
	(await due()).members.find((m) => m.discordId === discordId)?.roles;
const report = (discordId: string, held: number, outcome = "ok") =>
	call("/roles/report", {
		body: { discordId, held, outcome },
		method: "POST",
	});
const nextAt = async (discordId: string) =>
	(await DiscordRoleStateModel.findOne({ discordId }).lean())?.nextAt.getTime();
const setPlus = (name: keyof typeof userIds, until: Date) =>
	ProfileModel.updateOne(
		{ userId: userIds[name] },
		{ $set: { plusUntil: until } }
	);

/** Waits for the background nudge of a Titan+ change (role-nudge.ts). */
async function dueAtOnce(discordId: string): Promise<boolean> {
	for (let i = 0; i < 50; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: polling for the nudge
		if ((await nextAt(discordId)) === 0) {
			return true;
		}
		await new Promise((r) => setTimeout(r, 20));
	}
	return false;
}

/** The headers of a website request of this player. */
async function signedIn(name: keyof typeof userIds) {
	const ctx = await auth.$context;
	const session = await ctx.internalAdapter.createSession(userIds[name]);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		origin: new URL(ENV.BETTER_AUTH_URL).origin,
	};
}

describe("the Titan+ role", () => {
	test("a linked subscriber gets it without sharing, a private one too", async () => {
		await setPlus("Alpha", new Date(Date.now() + DAY));
		await setPlus("Hidden", new Date(Date.now() + DAY));
		const body = await due();
		expect([...body.managed].sort()).toEqual([ROLE.five, ROLE.plus]);
		expect(
			[...body.members].sort((a, b) => a.discordId.localeCompare(b.discordId))
		).toEqual([
			// Never turned sharing on: Titan+ only, no level role.
			{ discordId: ID.alpha, roles: [ROLE.plus] },
			{ discordId: ID.bravo, roles: [ROLE.five] },
			// Shares, but the profile is private: Titan+ only.
			{ discordId: ID.hidden, roles: [ROLE.plus] },
		]);
	});

	test("a staff role brings it at once, and takes it along when it ends", async () => {
		await report(ID.bravo, 1);
		expect(await nextAt(ID.bravo)).toBeGreaterThan(Date.now());
		const bravo = await ProfileModel.findOne({
			userId: userIds.Bravo,
		}).lean();
		await upsertStaff(userIds.Bravo, bravo?.steamId, {
			expiresAt: null,
			flags: "",
			nickname: "",
			role: "mod",
		});
		expect(await dueAtOnce(ID.bravo)).toBe(true);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.plus, ROLE.five]);
		await report(ID.bravo, 2);
		await removeStaff(userIds.Bravo, bravo?.steamId);
		expect(await dueAtOnce(ID.bravo)).toBe(true);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
	});

	test("it is looked at again right after Titan+ ends, then taken back", async () => {
		const ends = new Date(Date.now() + HOUR);
		await setPlus("Alpha", ends);
		await report(ID.alpha, 1);
		expect(await nextAt(ID.alpha)).toBe(ends.getTime() + 5000);
		const before = Date.now();
		await report(ID.hidden, 1);
		await report(ID.bravo, 1);
		expect(await nextAt(ID.hidden)).toBeGreaterThanOrEqual(before + 6 * HOUR);
		expect((await due()).members).toEqual([]);

		// Five seconds after the end: due, with no role left.
		const later = new Date(ends.getTime() + 5000);
		expect(await dueMembers(RULES, later)).toEqual([
			{ discordId: ID.alpha, roles: [] },
		]);
		// The bot took it: nothing is left to follow, the member is forgotten.
		await recordRoleCheck(
			RULES,
			{ discordId: ID.alpha, held: 0, outcome: "ok" },
			later
		);
		expect(await nextAt(ID.alpha)).toBeUndefined();
	});

	test("starting and ending Titan+ make the member due at once", async () => {
		await extendPlus(userIds.Alpha, DAY);
		expect(await dueAtOnce(ID.alpha)).toBe(true);
		expect(await rolesOf(ID.alpha)).toEqual([ROLE.plus]);
		await report(ID.alpha, 1);
		expect(await nextAt(ID.alpha)).toBeGreaterThan(Date.now());

		// A refund takes all of it.
		await shortenPlus(userIds.Alpha, 10 * DAY);
		expect(await dueAtOnce(ID.alpha)).toBe(true);
		expect(await rolesOf(ID.alpha)).toEqual([]);
		// Discord still shows it: it stays due until it is gone.
		await report(ID.alpha, 1);
		expect(await rolesOf(ID.alpha)).toEqual([]);
		await report(ID.alpha, 0);
		expect(await nextAt(ID.alpha)).toBeUndefined();
	});

	test("it comes back at once when a ban is lifted or runs out", async () => {
		await setPlus("Alpha", new Date(Date.now() + DAY));
		const ban = await BanModel.create({
			discordUserId: ID.alpha,
			origin: "discord",
			permanent: true,
			reason: "raiding",
			steamId: steamIds.Alpha,
			userId: userIds.Alpha,
		});
		expect(await rolesOf(ID.alpha)).toEqual([]);
		await report(ID.alpha, 0);
		expect(await nextAt(ID.alpha)).toBeGreaterThan(Date.now());
		await liftOnSite([String(ban._id)], new Date());
		expect(await dueAtOnce(ID.alpha)).toBe(true);
		expect(await rolesOf(ID.alpha)).toEqual([ROLE.plus]);
		await report(ID.alpha, 1);

		// A timed ban that ended by itself (admin/ended-bans.ts).
		await UserModel.updateOne(
			{ _id: userIds.Alpha },
			{ $set: { banExpires: new Date(Date.now() - 1000), banned: true } }
		);
		await clearEndedBans();
		expect(await dueAtOnce(ID.alpha)).toBe(true);

		await setPlus("Alpha", new Date(0));
		expect(await rolesOf(ID.alpha)).toEqual([]);
		await report(ID.alpha, 0);
	});

	test("a purchase asks for the look only once it is saved", async () => {
		await withTransaction(async (session) => {
			await extendPlus(userIds.Alpha, DAY, session);
			// A look now would still see no Titan+.
			await new Promise((r) => setTimeout(r, 200));
			expect(await nextAt(ID.alpha)).toBeUndefined();
		});
		expect(await dueAtOnce(ID.alpha)).toBe(true);
		expect(await rolesOf(ID.alpha)).toEqual([ROLE.plus]);

		await setPlus("Alpha", new Date(0));
		expect(await rolesOf(ID.alpha)).toEqual([]);
		await report(ID.alpha, 0);
	});

	test("an unlink on the website takes it back, a new link brings it", async () => {
		const res = await createApp().request(
			"/api/core/settings/connections/discord",
			{ headers: await signedIn("Hidden"), method: "DELETE" }
		);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ removed: true });
		expect(await nextAt(ID.hidden)).toBe(0);
		expect(await rolesOf(ID.hidden)).toEqual([]);
		await report(ID.hidden, 0);
		expect(await nextAt(ID.hidden)).toBeUndefined();

		// services.ts onAccountLinked runs this after a Discord link.
		await linkDiscord(ID.hidden, userIds.Hidden);
		await checkRolesOfUserNow(userIds.Hidden);
		expect(await nextAt(ID.hidden)).toBe(0);
		expect(await rolesOf(ID.hidden)).toEqual([ROLE.plus]);
	});
});

describe("the roles only an open profile has", () => {
	test("go at once when it is made private, and come back when it is public", async () => {
		const bravo = await ProfileModel.findOne({
			userId: userIds.Bravo,
		}).lean();
		if (!bravo) {
			throw new Error("Bravo has no profile");
		}
		await due();
		await report(ID.bravo, 1);
		expect(await rolesOf(ID.bravo)).toBeUndefined();

		await savePlayerSettings(bravo._id, { privateProfile: true });
		expect(await rolesOf(ID.bravo)).toEqual([]);
		await report(ID.bravo, 0);
		// Another setting changes no role.
		await savePlayerSettings(bravo._id, { privateContracts: true });
		expect(await rolesOf(ID.bravo)).toBeUndefined();

		const res = await createApp().request("/api/core/settings/privacy", {
			body: JSON.stringify({ privateProfile: false }),
			headers: {
				...(await signedIn("Bravo")),
				"content-type": "application/json",
			},
			method: "PATCH",
		});
		expect(res.status).toBe(200);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
	});
});
