// `bun src/scripts/test-run.ts bun test …` — runs the test command, then drops
// the `hype_test_*_p<pid>` databases of exactly that test process. Under
// --isolate every file of a run shares one per-process database
// (@hype/db/testing), and the last file cannot know it is the last, so
// without this the run's database stayed until the next run's preload sweep
// or `bun run test:db:sweep`. Exits with the test command's exit code; an
// interrupted run (Ctrl+C) is still swept by the next run.
import { mongoose } from "@hype/db";
import { sweepTestDatabases } from "@hype/db/testing";
import { spawn } from "bun";

const command = process.argv.slice(2);
if (command.length === 0) {
	console.error("usage: bun src/scripts/test-run.ts bun test [args…]");
	process.exit(2);
}

const child = spawn(command, {
	stdio: ["inherit", "inherit", "inherit"],
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => child.kill(signal));
}
const code = await child.exited;

const url =
	process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const client = new mongoose.mongo.MongoClient(url, {
	serverSelectionTimeoutMS: 1500,
});
try {
	await sweepTestDatabases(client, { pid: child.pid });
} catch {
	// No MongoDB (unit-only run): nothing to drop.
} finally {
	await client.close().catch(() => undefined);
}
process.exit(code ?? 1);
