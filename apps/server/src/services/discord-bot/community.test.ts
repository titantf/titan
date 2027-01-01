// Discord roles and activity credits (routes/discord-community.ts) with their
// settings on, through the real app and a test database: who gets which role,
// how roles are taken back, and what stops the credits from being farmed.
// community-off.test.ts covers the settings unset.
import { describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { failOnCall } from "../market/testing/failpoint";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";

const ROLE = {
	donor: "900000000000000001",
	five: "900000000000000002",
	plus: "900000000000000003",
	seven: "900000000000000004",
	top: "900000000000000005",
};
const RATES = { perDay: 25, perSlot: 10 };

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;
process.env.DISCORD_ROLE_RULES = `level:5=${ROLE.five}, level:7=${ROLE.seven}, plus=${ROLE.plus}, donor=${ROLE.donor}, season:3=${ROLE.top}`;
process.env.DISCORD_ACTIVITY_CREDITS = `${RATES.perSlot},${RATES.perDay}`;

const { AccountModel, call, discordLink, linkDiscord, steamIds, userIds } =
	await bootBotApi();
const {
	BanModel,
	DiscordActivityDayModel,
	DiscordRoleStateModel,
	DonationModel,
	LedgerEntryModel,
	ProfileModel,
	SeasonModel,
	SeasonPlayerModel,
	TradeBotDonationModel,
} = await import("@hype/db");
const { getBalances } = await import("@hype/db/lib/wallet");
const { ACTIVITY_SLOT_MS, discordAccountCreated, payActivity } = await import(
	"./activity-credits"
);
const { parseActivityRates, parseRoleRules } = await import(
	"./community-settings"
);
const { checkRolesSoon, recordRoleCheck } = await import("./role-sync");
const setting = parseRoleRules(process.env.DISCORD_ROLE_RULES);
if (!("value" in setting && setting.value)) {
	throw new Error("the test role rules do not parse");
}
const RULES = setting.value;

const DAY = 86_400_000;
const HOUR = 3_600_000;

async function post<T>(path: string, body: unknown = {}) {
	const res = await call(path, { body, method: "POST" });
	return { body: res.body as unknown as T, status: res.status };
}

interface Due {
	enabled: boolean;
	managed: string[];
	members: { discordId: string; roles: string[] }[];
}

const due = async () => (await post<Due>("/roles/due")).body;
const rolesOf = async (discordId: string) =>
	(await due()).members.find((m) => m.discordId === discordId)?.roles;
const report = (discordId: string, held: number, outcome = "ok") =>
	post<{ enabled: boolean }>("/roles/report", { discordId, held, outcome });
const nextAt = async (discordId: string) =>
	(await DiscordRoleStateModel.findOne({ discordId }).lean())?.nextAt.getTime();
const share = (discordId: string, shared: boolean) =>
	call("/link/sharing", { body: { shared }, discordId, method: "PUT" });

describe("the settings", () => {
	test("unset is off, a wrong value is refused without being repeated", () => {
		for (const parse of [parseRoleRules, parseActivityRates]) {
			expect(parse(undefined)).toEqual({ value: null });
			expect(parse("  ")).toEqual({ value: null });
		}
		for (const raw of [
			"level=900000000000000001",
			"level:0=900000000000000001",
			"level:10=12",
			"plus:1=900000000000000001",
			"admin=900000000000000001",
			"plus=900000000000000001,",
			"season:99999=900000000000000001",
			"season:9999=900000000000000001",
		]) {
			const answer = parseRoleRules(raw);
			expect(answer).toHaveProperty("problem");
			expect(JSON.stringify(answer)).not.toContain("900000000000000001");
		}
		for (const raw of ["5", "0,10", "5,0", "1.5,10", "20,10", "-5,10", "a,b"]) {
			expect(parseActivityRates(raw)).toHaveProperty("problem");
		}
	});
});

describe("starboard posts", () => {
	const messageId = "200000000000000001";
	const postId = "200000000000000002";
	const ask = async (body: object) =>
		(await post("/starboard/post", { messageId, ...body })).body;

	test("a message keeps its post, also once staff deleted it", async () => {
		expect(await ask({})).toEqual({ posted: false, postId: null });
		expect(await ask({ postId })).toEqual({ posted: true, postId });
		expect(await ask({})).toEqual({ posted: true, postId });
		await ask({ postId: null });
		expect(await ask({})).toEqual({ posted: true, postId: null });
		expect((await post("/starboard/post", { messageId: "x" })).status).toBe(
			400
		);
	});
});

describe("roles", () => {
	test("only a member who shares gets a role, a private profile none", async () => {
		const body = await due();
		expect(body.enabled).toBe(true);
		expect([...body.managed].sort()).toEqual(Object.values(ROLE).sort());
		expect(
			[...body.members].sort((a, b) => a.discordId.localeCompare(b.discordId))
		).toEqual([
			{ discordId: ID.bravo, roles: [ROLE.five] },
			{ discordId: ID.hidden, roles: [] },
		]);
	});

	test("a member stays due until reported, then rests for hours", async () => {
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
		const before = Date.now();
		expect((await report(ID.bravo, 1)).body).toEqual({ enabled: true });
		await report(ID.hidden, 0);
		expect((await due()).members).toEqual([]);
		expect(await nextAt(ID.bravo)).toBeGreaterThanOrEqual(before + 6 * HOUR);

		await report(ID.bravo, 0, "failed");
		expect(await nextAt(ID.bravo)).toBeLessThan(before + 2 * HOUR);
		await report(ID.bravo, 0, "absent");
		expect(await nextAt(ID.bravo)).toBeGreaterThanOrEqual(before + 6 * HOUR);
		expect(await nextAt(ID.bravo)).toBeLessThan(before + 7 * HOUR);
	});

	test("a member who joins is due at once, a stranger changes nothing", async () => {
		expect(await rolesOf(ID.bravo)).toBeUndefined();
		const joined = (discordId: string) => post("/roles/joined", { discordId });
		expect((await joined(ID.bravo)).body).toEqual({ enabled: true });
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
		await report(ID.bravo, 1);
		expect(await rolesOf(ID.bravo)).toBeUndefined();

		expect((await joined(ID.nobody)).body).toEqual({ enabled: true });
		expect(await nextAt(ID.nobody)).toBeUndefined();
		expect((await joined("12")).status).toBe(400);
	});

	test("a change while the bot sets the roles leaves the member due", async () => {
		await checkRolesSoon(ID.bravo);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
		await checkRolesSoon(ID.bravo);
		await report(ID.bravo, 1);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
		await report(ID.bravo, 1);
		expect(await rolesOf(ID.bravo)).toBeUndefined();
	});

	test("turning sharing on brings the highest level role only", async () => {
		expect((await share(ID.alpha, true)).status).toBe(200);
		expect(await rolesOf(ID.alpha)).toEqual([ROLE.seven]);
	});

	test("Titan+, a donation and a season rank add theirs", async () => {
		await ProfileModel.updateOne(
			{ userId: userIds.Alpha },
			{ $set: { plusUntil: new Date(Date.now() + DAY) } }
		);
		await DonationModel.create({
			amountCents: 500,
			currency: "USD",
			months: 1,
			steamId: steamIds.Alpha,
			userId: userIds.Alpha,
		});
		await SeasonModel.create({
			endsAt: new Date(Date.now() + 10 * DAY),
			name: "Season 1",
			number: 1,
			startsAt: new Date(Date.now() - 10 * DAY),
		});
		await SeasonPlayerModel.create({
			country: "SG",
			season: 1,
			steamId: steamIds.Alpha,
			userId: userIds.Alpha,
			xp: 3000,
		});
		expect((await rolesOf(ID.alpha))?.sort()).toEqual(
			[ROLE.donor, ROLE.plus, ROLE.seven, ROLE.top].sort()
		);
	});

	test("items given to the trade bot make a donor, until they are taken back", async () => {
		const _id = "9000000001";
		await TradeBotDonationModel.create({
			_id,
			items: [{ count: 1, kind: "keys", name: "Mann Co. Supply Crate Key" }],
			receivedAt: new Date(),
			state: "received",
			steamId: steamIds.Bravo,
			valueCents: 200,
		});
		await checkRolesSoon(ID.bravo);
		expect((await rolesOf(ID.bravo))?.sort()).toEqual(
			[ROLE.donor, ROLE.five].sort()
		);
		await TradeBotDonationModel.updateOne(
			{ _id },
			{ $set: { state: "reversed" } }
		);
		expect(await rolesOf(ID.bravo)).toEqual([ROLE.five]);
		await report(ID.bravo, 1);
		expect(await rolesOf(ID.bravo)).toBeUndefined();
	});

	test("a ban takes them all", async () => {
		await BanModel.create({ permanent: true, steamId: steamIds.Alpha });
		expect(await rolesOf(ID.alpha)).toEqual([]);
		await BanModel.deleteMany({ steamId: steamIds.Alpha });
		expect(await rolesOf(ID.alpha)).toHaveLength(4);
	});

	test("sharing off leaves Titan+, the end of Titan+ takes it too", async () => {
		await report(ID.alpha, 4);
		expect(await rolesOf(ID.alpha)).toBeUndefined();
		await share(ID.alpha, false);
		// Titan+ needs no sharing; the level, donor and season roles do.
		expect(await rolesOf(ID.alpha)).toEqual([ROLE.plus]);
		await report(ID.alpha, 1);
		expect(await rolesOf(ID.alpha)).toBeUndefined();
		// Titan+ ends (commerce/plus.ts nudges the member).
		await ProfileModel.updateOne(
			{ userId: userIds.Alpha },
			{ $set: { plusUntil: new Date(Date.now() - 1000) } }
		);
		await checkRolesSoon(ID.alpha);
		expect(await rolesOf(ID.alpha)).toEqual([]);
		// Discord still shows one: it stays on the list.
		await report(ID.alpha, 1);
		expect(await rolesOf(ID.alpha)).toEqual([]);
		// Discord refused: it is tried again later, not dropped.
		await report(ID.alpha, 1, "failed");
		expect(await nextAt(ID.alpha)).toBeGreaterThan(Date.now());
		await recordRoleCheck(RULES, {
			discordId: ID.alpha,
			held: 0,
			outcome: "ok",
		});
		expect(await nextAt(ID.alpha)).toBeUndefined();
	});

	test("an unlink takes the roles back too", async () => {
		expect(await rolesOf(ID.bravo)).toBeUndefined();
		const { userId } = (await discordLink(ID.bravo)) ?? {};
		expect(
			(await call("/link", { discordId: ID.bravo, method: "DELETE" })).status
		).toBe(200);
		expect(await rolesOf(ID.bravo)).toEqual([]);
		await report(ID.bravo, 0);
		expect(await nextAt(ID.bravo)).toBeUndefined();
		await linkDiscord(ID.bravo, String(userId));
	});

	test("a changed Discord name reaches the link, a report without one keeps it", async () => {
		const named = (discordId: string, username: string) =>
			post("/roles/report", { discordId, held: 0, outcome: "ok", username });
		const nameOf = async (discordId: string) =>
			(await discordLink(discordId))?.username;
		const other = await nameOf(ID.alpha);
		await named(ID.bravo, "bravo_old");
		expect(await nameOf(ID.bravo)).toBe("bravo_old");
		await named(ID.bravo, "bravo_new");
		expect(await nameOf(ID.bravo)).toBe("bravo_new");
		await report(ID.bravo, 0);
		expect(await nameOf(ID.bravo)).toBe("bravo_new");
		expect(await nameOf(ID.alpha)).toBe(other);
		// Somebody without a link gets none, and an empty name is refused.
		await named(ID.nobody, "stranger");
		expect(await discordLink(ID.nobody)).toBeNull();
		expect((await named(ID.bravo, "")).status).toBe(400);
	});

	test("a report must name a Discord id and a known outcome", async () => {
		expect((await report("12", 0)).status).toBe(400);
		expect((await report(ID.bravo, 0, "maybe")).status).toBe(400);
	});
});

describe("activity credits", () => {
	const slotNow = () => Math.floor(Date.now() / ACTIVITY_SLOT_MS);
	const credits = async (name: keyof typeof userIds) =>
		(await getBalances(userIds[name]))?.credits ?? 0;
	const report5 = (slot: number, ...users: string[]) =>
		post<{ credited: number; enabled: boolean }>("/activity", { slot, users });
	/** Noon of a day far from now, so that no slot of a test crosses midnight. */
	const noon = new Date("2026-03-10T12:00:00Z");
	const noonSlot = noon.getTime() / ACTIVITY_SLOT_MS;

	test("a slot pays a linked player once, with a wallet entry", async () => {
		const before = await credits("Alpha");
		const slot = slotNow();
		expect((await report5(slot, ID.alpha, ID.alpha, ID.nobody)).body).toEqual({
			credited: 1,
			enabled: true,
		});
		expect((await report5(slot, ID.alpha)).body.credited).toBe(0);
		expect(await credits("Alpha")).toBe(before + RATES.perSlot);
		const entries = await LedgerEntryModel.find({
			reason: "discord.activity",
		}).lean();
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			currency: "credits",
			delta: RATES.perSlot,
		});
	});

	test("the day's cap holds, also when reports arrive together", async () => {
		const before = await credits("Bravo");
		const paid = await Promise.all(
			[0, 1, 2, 3].map((i) =>
				payActivity(
					RATES,
					noonSlot + i,
					[ID.bravo],
					new Date(noon.getTime() + HOUR / 2)
				)
			)
		);
		expect(paid.reduce((a, b) => a + b, 0)).toBe(2);
		expect(await credits("Bravo")).toBe(before + 2 * RATES.perSlot);
		// The next day starts at zero.
		const tomorrow = new Date(noon.getTime() + DAY);
		expect(
			await payActivity(
				RATES,
				tomorrow.getTime() / ACTIVITY_SLOT_MS,
				[ID.bravo],
				tomorrow
			)
		).toBe(1);
	});

	test("a moved link does not earn a second day", async () => {
		const other = "100000000000000055";
		await AccountModel.updateOne(
			{ accountId: ID.bravo, providerId: "discord" },
			{ $set: { accountId: other } }
		);
		expect(await payActivity(RATES, noonSlot + 5, [other], noon)).toBe(0);
		const late = new Date(noon.getTime() + HOUR / 2);
		expect(await payActivity(RATES, noonSlot + 5, [other], late)).toBe(0);
		expect(
			await DiscordActivityDayModel.countDocuments({ discordId: other })
		).toBe(0);
		await AccountModel.updateOne(
			{ accountId: other, providerId: "discord" },
			{ $set: { accountId: ID.bravo } }
		);
	});

	test("no pay for a late or future slot, a low level, a ban or a new account", async () => {
		const at = new Date("2026-04-10T12:00:00Z");
		const slot = at.getTime() / ACTIVITY_SLOT_MS;
		const pay = (id = ID.alpha, s = slot) => payActivity(RATES, s, [id], at);
		expect(await pay(ID.alpha, slot - 13)).toBe(0);
		expect(await pay(ID.alpha, slot + 1)).toBe(0);

		await ProfileModel.updateOne(
			{ userId: userIds.Alpha },
			{ $set: { score: 4999 } }
		);
		expect(await pay()).toBe(0);
		await ProfileModel.updateOne(
			{ userId: userIds.Alpha },
			{ $set: { score: 9000 } }
		);

		await BanModel.create({ permanent: true, steamId: steamIds.Alpha });
		expect(await pay()).toBe(0);
		await BanModel.deleteMany({ steamId: steamIds.Alpha });

		// The same player, the Discord account a day before its thirtieth day.
		const created = discordAccountCreated(ID.alpha);
		const young = new Date(created + 29 * DAY);
		expect(
			await payActivity(
				RATES,
				Math.floor(young.getTime() / ACTIVITY_SLOT_MS),
				[ID.alpha],
				young
			)
		).toBe(0);
		expect(await pay()).toBe(1);
	});

	test("a member whose payment fails does not stop the others, and is paid on the next report", async () => {
		const at = new Date("2026-05-10T12:00:00Z");
		const pay = () =>
			payActivity(
				RATES,
				at.getTime() / ACTIVITY_SLOT_MS,
				[ID.alpha, ID.bravo],
				at
			);
		const total = async () =>
			(await credits("Alpha")) + (await credits("Bravo"));
		const before = [await credits("Alpha"), await credits("Bravo")];
		const sum = await total();
		const armed = failOnCall(DiscordActivityDayModel, "updateOne");
		try {
			await expect(pay()).rejects.toThrow(
				"1 members did not get their credits for activity"
			);
		} finally {
			armed.restore();
		}
		expect(await total()).toBe(sum + RATES.perSlot);

		// The bot sends the slot again: only who is owed is paid.
		expect(await pay()).toBe(1);
		expect(await pay()).toBe(0);
		expect([await credits("Alpha"), await credits("Bravo")]).toEqual(
			before.map((n) => n + RATES.perSlot)
		);
	});

	test("the age of a Discord account comes from its id", () => {
		// Discord's documented example id.
		expect(discordAccountCreated("175928847299117063")).toBe(
			Date.parse("2016-04-30T11:18:25.796Z")
		);
	});
});
