// A banned account opens no ticket through the Discord or Steam bot: the
// website lets it do nothing but appeal (lib/ban-gate.ts).
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { bootBotApi, ID, TOKEN_HASHES } from "../discord-bot/test-helpers";

setDefaultTimeout(60_000);

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, steamIds, userIds } = await bootBotApi();
const { BanModel, BugReportModel, SupportTicketModel, UserModel } =
	await import("@hype/db");
const { forgetBanLockouts } = await import("../../lib/ban-gate");
const { openSteamTicket } = await import("./chat-tickets");

const REFUSED = { skipped: [], status: "banned" as const, ticket: null };
const ASK = { details: "", kind: "bug", message: "Let me in" } as const;

const opened = async () =>
	(await SupportTicketModel.countDocuments()) +
	(await BugReportModel.countDocuments());

const fromDiscord = async () =>
	(await call("/tickets", { body: ASK, discordId: ID.alpha, method: "POST" }))
		.body as unknown;

async function ban(fields: Record<string, unknown> = {}) {
	await BanModel.create({
		permanent: true,
		reason: "Aimbot",
		steamId: steamIds.Alpha,
		...fields,
	});
	forgetBanLockouts();
}

afterEach(async () => {
	await BanModel.deleteMany({});
	await UserModel.updateOne({ _id: userIds.Alpha }, { role: "user" });
	forgetBanLockouts();
});

describe("a ticket of a banned account", () => {
	test("is refused from Discord and from Steam chat, and nothing is stored", async () => {
		const before = await opened();
		await ban();
		expect(await fromDiscord()).toEqual(REFUSED);
		expect(await openSteamTicket(steamIds.Alpha, ASK)).toEqual(REFUSED);
		expect(await opened()).toBe(before);
	});

	test("is opened again once the ban is over", async () => {
		await ban({ expiresAt: new Date(Date.now() - 60_000), permanent: false });
		expect(await fromDiscord()).toMatchObject({ status: "opened" });
		expect(await openSteamTicket(steamIds.Alpha, ASK)).toMatchObject({
			status: "opened",
		});
	});

	test("is opened for staff, as on the website", async () => {
		await UserModel.updateOne({ _id: userIds.Alpha }, { role: "mod" });
		await ban();
		expect(await fromDiscord()).toMatchObject({ status: "opened" });
	});
});
