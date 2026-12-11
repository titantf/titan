// `bun run test:chaos` — fault-injection suites (src/chaos/*.test.ts) against
// a replica set that allows MongoDB fail points.
//
// - CHAOS_DATABASE_URL set (CI: a mongo container started with
//   `--setParameter enableTestCommands=1`): run the suites against it.
// - Otherwise start a private single-node replica set with test commands on a
//   free port in a temporary directory (mongod from MONGOD_BIN, PATH or
//   /opt/mongo/bin), run the suites, then stop it and delete its files. The
//   shared development replica set is never touched: fail points are global
//   to a mongod.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MongoClient } from "mongodb";

const SERVER_DIR = join(import.meta.dir, "..", "..");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function runSuites(url: string): number {
	const extra = process.argv.slice(2);
	const res = spawnSync("bun", ["test", "--isolate", "src/chaos", ...extra], {
		cwd: SERVER_DIR,
		env: {
			...process.env,
			CHAOS_DATABASE_URL: url,
			HYPE_REQUIRE_FAILPOINTS: "1",
		},
		stdio: "inherit",
	});
	return res.status ?? 1;
}

function findMongod(): string | null {
	const candidates = [
		process.env.MONGOD_BIN,
		...(process.env.PATH ?? "").split(":").map((dir) => join(dir, "mongod")),
		"/opt/mongo/bin/mongod",
		"/usr/bin/mongod",
	];
	return candidates.find((c): c is string => !!c && existsSync(c)) ?? null;
}

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const srv = createServer();
		srv.once("error", reject);
		srv.listen(0, "127.0.0.1", () => {
			const address = srv.address();
			srv.close(() =>
				typeof address === "object" && address
					? resolve(address.port)
					: reject(new Error("no port"))
			);
		});
	});
}

async function waitFor<T>(
	what: string,
	probe: () => Promise<T | null>,
	timeoutMs = 60_000
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: polling
		const value = await probe().catch(() => null);
		if (value) {
			return value;
		}
		if (Date.now() > deadline) {
			throw new Error(`chaos: timed out waiting for ${what}`);
		}
		await sleep(250);
	}
}

async function withPrivateReplicaSet(binary: string): Promise<number> {
	const port = await freePort();
	const dir = mkdtempSync(join(tmpdir(), "hype-chaos-rs-"));
	const child = spawn(
		binary,
		[
			"--replSet",
			"chaosrs",
			"--dbpath",
			dir,
			"--port",
			String(port),
			"--bind_ip",
			"127.0.0.1",
			"--setParameter",
			"enableTestCommands=1",
			"--wiredTigerCacheSizeGB",
			"0.25",
			"--logpath",
			join(dir, "mongod.log"),
		],
		{ stdio: "ignore" }
	);
	const host = `127.0.0.1:${port}`;
	try {
		const direct = new MongoClient(`mongodb://${host}/?directConnection=true`, {
			serverSelectionTimeoutMS: 2000,
		});
		await waitFor("mongod", async () => {
			await direct.connect();
			return (await direct.db("admin").command({ ping: 1 })).ok === 1;
		});
		await direct.db("admin").command({
			replSetInitiate: { _id: "chaosrs", members: [{ _id: 0, host }] },
		});
		await waitFor(
			"primary",
			async () =>
				(await direct.db("admin").command({ hello: 1 })).isWritablePrimary ===
				true
		);
		await direct.close();
		return runSuites(`mongodb://${host}/?replicaSet=chaosrs`);
	} finally {
		if (child.pid) {
			process.kill(child.pid, "SIGTERM");
		}
		await new Promise((resolve) => {
			if (child.exitCode !== null) {
				resolve(undefined);
				return;
			}
			child.once("exit", resolve);
			setTimeout(() => {
				if (child.exitCode === null && child.pid) {
					process.kill(child.pid, "SIGKILL");
				}
			}, 15_000);
		});
		rmSync(dir, { force: true, recursive: true });
	}
}

if (process.env.CHAOS_DATABASE_URL) {
	process.exit(runSuites(process.env.CHAOS_DATABASE_URL));
}
const mongod = findMongod();
if (!mongod) {
	console.error(
		"chaos: no mongod binary found (set MONGOD_BIN) and CHAOS_DATABASE_URL is not set"
	);
	process.exit(1);
}
process.exit(await withPrivateReplicaSet(mongod));
