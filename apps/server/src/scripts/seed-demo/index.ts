#!/usr/bin/env bun
/**
 * Demo data seed — realistic, deterministic content for every web route.
 *
 *   bun run db:seed:demo                       # seed DATABASE_URL (skips finished sections)
 *   bun run db:seed:demo --reset               # drop the database first (asks for --yes unless
 *                                              # the db name contains demo/e2e/test/seed)
 *   bun run db:seed:demo --ids-out ids.json    # write the seeded ids (e2e route manifest)
 *   bun run db:seed:demo --only forum,market   # run selected sections (still in order)
 *   DATABASE_URL=mongodb://127.0.0.1:27017/hype_demo?replicaSet=rs0 bun run db:seed:demo
 *
 * Every row goes through the real code paths: users are created like a Steam
 * sign-in, everything else through the HTTP API in-process (as the seeded
 * user who would do it) and the jobs that settle games/draws. Only data the
 * game servers produce (stats, heartbeat-derived history, Novus) and catalogue
 * rows that have no API are written with the models.
 *
 * Idempotent: each finished section is recorded in `seed_demo_state`; a re-run
 * skips it. Users are always upserted (by SteamID). Refuses NODE_ENV=production.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
	options: {
		"bot-token": { type: "string" },
		heartbeat: { type: "boolean" },
		help: { short: "h", type: "boolean" },
		"ids-out": { type: "string" },
		only: { type: "string" },
		reset: { type: "boolean" },
		verbose: { short: "v", type: "boolean" },
		yes: { short: "y", type: "boolean" },
	},
});

if (args.help) {
	console.log(
		"Usage: bun run db:seed:demo [--reset [--yes]] [--only a,b] [--ids-out file] [--heartbeat [--bot-token t]] [-v]"
	);
	process.exit(0);
}

// No cron jobs in the seed process; jobs are run explicitly where needed.
process.env.JOBS_ENABLED = "false";
process.env.PUSH_ENABLED = "false";

const { ENV } = await import("../../env.server");
if (ENV.NODE_ENV === "production") {
	console.error("Refusing to seed demo data with NODE_ENV=production.");
	process.exit(1);
}
// Not new URL(): it throws on multi-host replica-set seed lists.
const { parseMongoUrl } = await import("@hype/db/lib/mongo-url");
const dbName = parseMongoUrl(ENV.DATABASE_URL).database || "test";
if (args.reset && !(/demo|e2e|test|seed/iu.test(dbName) || args.yes)) {
	console.error(
		`--reset drops "${dbName}". Pass --yes to confirm (or use a *demo*/*e2e* database).`
	);
	process.exit(1);
}

const { mongoose, RateLimitModel } = await import("@hype/db");
const { createApp } = await import("../../app");
await import("../../services");
const { initLogger } = await import("evlog");
const { Seeder } = await import("./context");
const { SECTIONS } = await import("./sections");
const { loadUsers, seedSessionTokens } = await import("./sections/users");
const { collectSeedIds } = await import("./ids");

if (args.reset) {
	console.log(`Dropping database "${dbName}"…`);
	await mongoose.connection.dropDatabase();
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.createIndexes())
	);
}

const app = createApp();
// One line per section instead of one wide event per in-process request.
initLogger({
	_suppressDrainWarning: true,
	env: { service: "hype-seed" },
	silent: !args.verbose,
});

const seeder = new Seeder({
	app,
	onRateLimited: async () => {
		await RateLimitModel.deleteMany({});
	},
	origin: new URL(ENV.BETTER_AUTH_URL).origin,
	verbose: Boolean(args.verbose),
});

const state = mongoose.connection.collection<{
	_id: string;
	doneAt: Date;
	version: number;
}>("seed_demo_state");
const only = args.only ? new Set(args.only.split(",")) : null;
const started = Date.now();

let failed = false;
if (args.heartbeat) {
	// Keep the demo game servers live (pings expire after 180 s) until killed.
	const { sendBotHeartbeat, sendHeartbeats, serverTokens } = await import(
		"./sections/servers"
	);
	const botToken = args["bot-token"];
	const botInstance = crypto.randomUUID().replaceAll("-", "");
	await loadUsers(seeder);
	const tokens = await serverTokens(seeder);
	console.log(
		`Sending heartbeats for ${tokens.size} demo servers every 60s (Ctrl+C to stop)`
	);
	let tick = 0;
	const stop = async () => {
		await mongoose.connection
			.collection("session")
			.deleteMany({ token: { $in: seedSessionTokens } });
		await mongoose.disconnect();
		process.exit(0);
	};
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
	for (;;) {
		await sendHeartbeats(seeder, tokens, tick).catch((error: unknown) =>
			console.error("heartbeat failed:", error)
		);
		if (botToken && ENV.TRADEBOT_HMAC_SECRET) {
			// Comma list during rotations: sign with the current (first) secret.
			const secret = ENV.TRADEBOT_HMAC_SECRET.split(",")[0] ?? "";
			await sendBotHeartbeat(seeder, botToken, secret, botInstance).catch(
				(error: unknown) => console.error("bot heartbeat failed:", error)
			);
		}
		tick += 1;
		await new Promise((r) => setTimeout(r, 60_000));
	}
}
console.log(`Seeding demo data into "${dbName}"`);
try {
	await loadUsers(seeder);
	for (const section of SECTIONS) {
		if (only && !only.has(section.name)) {
			continue;
		}
		const done = await state.findOne({ _id: section.name });
		if (done && done.version >= section.version) {
			console.log(`· ${section.name} (already seeded)`);
			continue;
		}
		const t0 = Date.now();
		const calls = seeder.callCount;
		console.log(`▸ ${section.name}`);
		await section.run(seeder);
		await state.updateOne(
			{ _id: section.name },
			{ $set: { doneAt: new Date(), version: section.version } },
			{ upsert: true }
		);
		console.log(
			`✓ ${section.name} (${seeder.callCount - calls} API calls, ${((Date.now() - t0) / 1000).toFixed(1)}s)`
		);
	}
	if (args["ids-out"]) {
		const ids = await collectSeedIds(seeder);
		await writeFile(args["ids-out"], `${JSON.stringify(ids, null, "\t")}\n`);
		console.log(`ids → ${args["ids-out"]}`);
	}
} catch (error) {
	failed = true;
	console.error("✗ seed failed:", error);
} finally {
	// The seed's own sessions are not left behind.
	await mongoose.connection
		.collection("session")
		.deleteMany({ token: { $in: seedSessionTokens } });
	await mongoose.disconnect();
}
console.log(
	`${failed ? "Failed" : "Done"} in ${((Date.now() - started) / 1000).toFixed(1)}s (${seeder.callCount} API calls)`
);
process.exit(failed ? 1 : 0);
