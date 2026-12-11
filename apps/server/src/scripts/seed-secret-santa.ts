#!/usr/bin/env bun
/**
 * Rebuild the demo Secret Santa event at a chosen stage, on a database that
 * already has the demo seed (`bun run db:seed:demo`):
 *
 *   cd apps/server && bun src/scripts/seed-secret-santa.ts --stage open
 *
 * Stages: upcoming, signup, confirm, wrap, final, waiting, open, done,
 * cancelled. The previous demo event is removed first (wrapped items go back
 * to their givers). Who is in which state: see
 * seed-demo/sections/secret-santa.ts. Refuses NODE_ENV=production.
 */
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		stage: { default: "wrap", type: "string" },
		verbose: { short: "v", type: "boolean" },
	},
});

// No cron jobs in this process: the stage steps are run explicitly.
process.env.JOBS_ENABLED = "false";
process.env.PUSH_ENABLED = "false";

const { ENV } = await import("../env.server");
if (ENV.NODE_ENV === "production") {
	console.error("Refusing to seed demo data with NODE_ENV=production.");
	process.exit(1);
}

const { mongoose, RateLimitModel } = await import("@hype/db");
const { createApp } = await import("../app");
await import("../services");
const { initLogger } = await import("evlog");
const { Seeder } = await import("./seed-demo/context");
const { loadUsers, seedSessionTokens } = await import(
	"./seed-demo/sections/users"
);
const { buildSanta, resetSanta, SEED_SANTA_STAGES } = await import(
	"./seed-demo/sections/secret-santa"
);

const stage = SEED_SANTA_STAGES.find((s) => s === args.stage);
if (!stage) {
	console.error(
		`Unknown stage "${args.stage}". Use one of: ${SEED_SANTA_STAGES.join(", ")}`
	);
	process.exit(1);
}

initLogger({
	_suppressDrainWarning: true,
	env: { service: "hype-seed" },
	silent: !args.verbose,
});
const seeder = new Seeder({
	app: createApp(),
	onRateLimited: async () => {
		await RateLimitModel.deleteMany({});
	},
	origin: new URL(ENV.BETTER_AUTH_URL).origin,
	verbose: Boolean(args.verbose),
});

let failed = false;
try {
	await loadUsers(seeder);
	await resetSanta();
	await buildSanta(seeder, stage);
	console.log(`Secret Santa demo event is at stage "${stage}".`);
} catch (error) {
	failed = true;
	console.error("✗ seed failed:", error);
} finally {
	await mongoose.connection
		.collection("session")
		.deleteMany({ token: { $in: seedSessionTokens } });
	await mongoose.disconnect();
}
process.exit(failed ? 1 : 0);
