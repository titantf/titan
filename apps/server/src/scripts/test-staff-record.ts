#!/usr/bin/env bun
/**
 * Dev/test only: a demo moderator with the record the admin application asks
 * for, for e2e proof flows (#1509).
 *
 *   HYPE_TEST_SESSIONS=true bun src/scripts/test-staff-record.ts --user u04
 *   HYPE_TEST_SESSIONS=true bun src/scripts/test-staff-record.ts --user u05 --days-short 30
 *
 * Gives the demo user every requirement of ELIGIBILITY_RULES.admin that the
 * seed can miss: playtime, days played, level, Discord, handled reports and
 * days on the team. `--days-short` leaves the days on the team that many short
 * and the rest met. An account that already has a Discord link is left as it
 * is, so a second run changes nothing. Refuses wherever test sessions are
 * refused (NODE_ENV production, https auth origin, no opt-in).
 */
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		"days-short": { default: "0", type: "string" },
		user: { type: "string" },
	},
});

process.env.JOBS_ENABLED = "false";
const { ENV } = await import("../env.server");
const { assertTestSessionsAllowed } = await import("./lib/test-session");
try {
	assertTestSessionsAllowed(ENV);
} catch (error) {
	console.error((error as Error).message);
	process.exit(1);
}

const { ELIGIBILITY_RULES } = await import("@hype/contracts/staff-eligibility");
const { AccountModel, createDb, mongoose, UserModel } = await import(
	"@hype/db"
);
const { makeEligible, makeModeratorRecord } = await import(
	"../services/support/eligibility-test-kit"
);
const { DEMO_PEOPLE, demoSteamId } = await import("./seed-demo/data");

async function giveRecord(key: string | undefined, short: number) {
	const index = DEMO_PEOPLE.findIndex((p) => p.key === key);
	if (index < 0 || DEMO_PEOPLE[index]?.role !== "mod") {
		throw new Error("--user must be a demo moderator");
	}
	const steamId = demoSteamId(index);
	const user = await UserModel.findOne({ steamId }).lean<{ _id: unknown }>();
	if (!user) {
		throw new Error(`No demo user ${key}: seed first`);
	}
	const userId = String(user._id);
	if (await AccountModel.exists({ providerId: "discord", userId })) {
		return;
	}
	const need = ELIGIBILITY_RULES.admin.moderatorDays ?? 0;
	await makeModeratorRecord(
		userId,
		steamId,
		short > 0 ? { days: need - short } : {}
	);
	// Last: its Discord link marks the account as done.
	await makeEligible(userId, steamId);
}

let exit = 0;
try {
	await createDb(ENV, { appName: "hype-test-staff-record" });
	await giveRecord(args.user, Number(args["days-short"]));
} catch (error) {
	console.error((error as Error).message);
	exit = 1;
} finally {
	await mongoose.disconnect();
}
process.exit(exit);
