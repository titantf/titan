// `bun run test:db:sweep` — drop the `hype_test_<scope>_p<pid>` databases left
// by test processes of this host that have exited (an interrupted run, or the
// last file of a run). Live runs, other hosts and every other database are
// left alone (@hype/db/testing `sweepTestDatabases`). The suites also sweep
// once per run from the apps/server test preload.
import { mongoose } from "@hype/db";
import { sweepTestDatabases } from "@hype/db/testing";

const url =
	process.env.TEST_MONGO_URL || "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const client = new mongoose.mongo.MongoClient(url, {
	serverSelectionTimeoutMS: 5000,
});
try {
	const dropped = await sweepTestDatabases(client);
	console.log(
		dropped.length
			? `dropped ${dropped.length}: ${dropped.join(", ")}`
			: "no stale test databases"
	);
} finally {
	await client.close();
}
