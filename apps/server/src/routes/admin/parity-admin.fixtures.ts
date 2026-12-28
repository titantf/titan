// Shared setup of the parity2 / admin review (r5) route suites
// (parity-admin-*.routes.test.ts): the app with the Discord webhooks
// configured, a capture of every Discord post, signed-in staff (mod, admin,
// root) and a request helper that sends an Idempotency-Key per mutation.
// A suite awaits `loadParityAdminSuite()` at its top level (it adds hooks).
import { afterAll, beforeAll } from "bun:test";
import {
	ApplicationThreadModel,
	BanModel,
	BugReportModel,
	ChallengeSetModel,
	ExchangeOrderModel,
	IdempotencyRecordModel,
	LedgerEntryModel,
	MapRequestThreadModel,
	mongoose,
	PlayerReportModel,
	ProfileModel,
	SponsorOrderThreadModel,
	SponsorshipThreadModel,
	SupportTicketModel,
	TitaniumRequestModel,
	UserModel,
} from "@hype/db";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import { captureDiscordWebhooks } from "../../testing/discord-webhooks";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";
import { createTestClient } from "../../testing/test-client";

/** The Discord role the announcement webhook pings. */
export const ANNOUNCE_ROLE_ID = "776362265200033804";

const PARITY_ADMIN_ENV = {
	DISCORD_ACTIVITY_WEBHOOK_URL: "https://discord.com/api/webhooks/2/activity",
	DISCORD_ANNOUNCEMENTS_ROLE_ID: ANNOUNCE_ROLE_ID,
	DISCORD_ANNOUNCEMENTS_WEBHOOK_URL:
		"https://discord.com/api/webhooks/1/announce",
	DISCORD_WEBHOOK_NEWS: "https://discord.com/api/webhooks/4/news",
	GAME_ADMIN_DISCORD_WEBHOOK: "https://discord.com/api/webhooks/3/game-admin",
};

/** Models whose unique indexes the suites rely on, built before any test. */
const INDEXED_MODELS = [
	UserModel,
	ProfileModel,
	BanModel,
	LedgerEntryModel,
	BugReportModel,
	PlayerReportModel,
	ApplicationThreadModel,
	SponsorshipThreadModel,
	SponsorOrderThreadModel,
	TitaniumRequestModel,
	MapRequestThreadModel,
	SupportTicketModel,
	ExchangeOrderModel,
	ChallengeSetModel,
	IdempotencyRecordModel,
];

export async function loadParityAdminSuite() {
	const { app, authEnv, ENV } = await loadTestApp(PARITY_ADMIN_ENV);
	const call = createTestClient(app, { origin: authEnv.origin });
	const newUser = sessionUserFactory(authEnv, {
		steamIdBase: 76_561_198_300_000_000n,
	});
	const makeUser = (role: string, name?: string): Promise<SessionUser> =>
		newUser(role, { name });

	const webhook = captureDiscordWebhooks();
	const staff = {} as Record<"admin" | "mod" | "root", SessionUser>;
	beforeAll(async () => {
		await resetTestDatabase();
		await Promise.all(INDEXED_MODELS.map((m) => m.init()));
		staff.mod = await makeUser("mod");
		staff.admin = await makeUser("admin");
		staff.root = await makeUser("root");
	}, 60_000);
	afterAll(async () => {
		await clearTestDatabase();
		await mongoose.disconnect();
	});

	return { app, call, ENV, makeUser, origin: authEnv.origin, staff, webhook };
}
