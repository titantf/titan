// Probe: does the game rev watcher (change stream) survive a short MongoDB
// network partition? Website-side writes (here: a wallet change on a profile)
// must keep reaching `game_player_revs` within ~1 s after the database is back.
//
//   cd apps/server && bun scripts/soak/revwatch-probe.ts [--partition 35]
//
// Spawns the mongo proxy and the API (NODE_ENV=production, rev watcher on) on
// its own `hype_test_soak_revwatch_<pid>` database, dropped at the end.
import { join } from "node:path";
import { sleep, spawn } from "bun";
import { MongoClient } from "mongodb";

const PARTITION_S =
	Number(process.argv[process.argv.indexOf("--partition") + 1] ?? "35") || 35;
const DB = `hype_test_soak_revwatch_${process.pid}`;
const PORT = 3800 + (process.pid % 90);
const PROXY = 27_300 + (process.pid % 90);
const SERVER_DIR = join(import.meta.dir, "..", "..");
const STEAM = "76561198399999999";

process.env.DATABASE_URL = `mongodb://127.0.0.1:27017/${DB}?replicaSet=rs0`;
process.env.NODE_ENV = "test";
process.env.BETTER_AUTH_SECRET ??=
	"soak-only-secret-for-the-game-api-0123456789";
process.env.BETTER_AUTH_URL ??= "http://localhost:3001";
process.env.CORS_ORIGIN ??= "http://localhost:3001";
process.env.POLAR_SUCCESS_URL ??= "http://localhost:3001/success";
const { mongoose } = await import("@hype/db");
const { ensureIndexes } = await import("@hype/db/lib/indexes");
await mongoose.connect(process.env.DATABASE_URL, { autoIndex: false });
await mongoose.connection.dropDatabase();
await ensureIndexes();
await mongoose.disconnect();

let replies: ((m: unknown) => void)[] = [];
const proxy = spawn(
	[
		"bun",
		join(import.meta.dir, "mongo-proxy.ts"),
		String(PROXY),
		"127.0.0.1",
		"27017",
	],
	{
		ipc(m) {
			const w = replies;
			replies = [];
			for (const f of w) {
				f(m);
			}
		},
		stdout: "ignore",
	}
);
const ctl = (m: Record<string, unknown>) =>
	new Promise((r) => {
		replies.push(r);
		proxy.send(m);
	});
await new Promise((r) => replies.push(r));

const api = spawn(["bun", "src/index.ts"], {
	cwd: SERVER_DIR,
	env: {
		...(process.env as Record<string, string>),
		DATABASE_URL: `mongodb://127.0.0.1:${PROXY}/${DB}?directConnection=true`,
		GAME_API_ALLOW_HTTP: "true",
		GAME_REV_WATCHER: "true",
		JOBS_ENABLED: "false",
		NODE_ENV: "production",
		PORT: String(PORT),
		PUSH_ENABLED: "false",
		TRUSTED_PROXY_HOPS: "0",
	},
	stderr: "pipe",
	stdout: "ignore",
});
const health = async () => {
	try {
		const res = await fetch(`http://127.0.0.1:${PORT}/healthz`);
		const body = (await res.json()) as Record<string, unknown>;
		return { status: res.status, ...body };
	} catch (error) {
		return { error: String(error) };
	}
};
for (let i = 0; i < 300; i += 1) {
	// biome-ignore lint/performance/noAwaitInLoops: readiness poll
	const r = await fetch(`http://127.0.0.1:${PORT}/readyz`).catch(() => null);
	if (r?.status === 200) {
		break;
	}
	await sleep(100);
}

const client = new MongoClient(
	`mongodb://127.0.0.1:27017/${DB}?replicaSet=rs0`
);
await client.connect();
const db = client.db();
const revOf = async () =>
	JSON.stringify(
		(await db.collection("game_player_revs").findOne({ steamId: STEAM }))?.revs
			?.wallet ?? null
	);
await db.collection("profiles").insertOne({ credits: 0, steamId: STEAM });

async function websiteWrite(label: string) {
	const before = await revOf();
	await db
		.collection("profiles")
		.updateOne({ steamId: STEAM }, { $inc: { credits: 100 } });
	await sleep(3000);
	const after = await revOf();
	console.log(
		`${label}: wallet rev ${before} -> ${after} (${before === after ? "NOT propagated" : "propagated"})`
	);
	return before !== after;
}

const out: Record<string, unknown> = {};
out.healthBefore = await health();
out.beforePartition = await websiteWrite("before partition");
console.log(`partition ${PARTITION_S} s`);
await ctl({ mode: "partition" });
await sleep(PARTITION_S * 1000);
await ctl({ mode: "pass" });
await sleep(10_000);
out.healthAfter = await health();
out.afterPartition = await websiteWrite("10 s after heal");
await sleep(30_000);
out.after40s = await websiteWrite("40 s after heal");
console.log(JSON.stringify(out, null, 1));

api.kill("SIGKILL");
const err = await new Response(api.stderr).text();
console.log(err.match(/"message":"\[game-revs\][^"]*"/gu)?.slice(0, 5));
proxy.kill();
await db.dropDatabase();
await client.close();
process.exit(0);
