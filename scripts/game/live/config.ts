/**
 * Settings of a local live test run (docs/game/LIVE-TESTS.md). Everything
 * comes from the environment or the command line; nothing here points at a
 * real deployment.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "../../..");
export const GAME = join(ROOT, "game");
export const SCRIPTING = join(GAME, "tf/addons/sourcemod/scripting");
export const TESTS = join(GAME, "tests");
export const BUILD = join(ROOT, "build/game/live");

export interface LiveConfig {
	/** Port of the local hype API the plugins talk to. */
	apiPort: number;
	/** Download and extract cache of the runtime archives. */
	cacheDir: string;
	/** Test database; its name must contain "test" (it is dropped first). */
	dbUrl: string;
	/** Leave the server and the API running after the suites. */
	keep: boolean;
	/** Map of the run (a stock map, so nothing is downloaded). */
	map: string;
	/** Game port (UDP) and RCON port (TCP) of the local server. */
	port: number;
	rconPassword: string;
	/** Root of the TF2 dedicated server install (holds srcds.exe and tf/). */
	serverDir: string;
	/** Suites to run (empty = all). */
	suites: string[];
}

function arg(argv: string[], name: string): string | undefined {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? undefined : argv[i + 1];
}

export function loadConfig(argv: string[]): LiveConfig {
	if (process.platform !== "win32") {
		throw new Error(
			"game:live runs a Windows TF2 dedicated server; see docs/game/LIVE-TESTS.md"
		);
	}
	const serverDir = arg(argv, "server") ?? process.env.TF2DS_DIR ?? "";
	if (!(serverDir && existsSync(join(serverDir, "srcds.exe")))) {
		throw new Error(
			"Set TF2DS_DIR (or --server) to a TF2 dedicated server install that has srcds.exe " +
				"(steamcmd +app_update 232250). Use a copy that nothing else runs."
		);
	}
	const dbUrl =
		arg(argv, "db") ??
		process.env.LIVE_DATABASE_URL ??
		"mongodb://127.0.0.1:27017/hype_test_game_live?replicaSet=rs0";
	if (!new URL(dbUrl).pathname.includes("test")) {
		throw new Error(
			`The live test database name must contain "test": ${dbUrl}`
		);
	}
	const port = Number(arg(argv, "port") ?? process.env.LIVE_PORT ?? 27_400);
	const suites = (arg(argv, "suites") ?? "")
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
	return {
		apiPort: Number(
			arg(argv, "api-port") ?? process.env.LIVE_API_PORT ?? port + 5
		),
		cacheDir: process.env.LIVE_CACHE_DIR ?? join(BUILD, "cache"),
		dbUrl,
		keep: argv.includes("--keep"),
		map: arg(argv, "map") ?? "cp_badlands",
		port,
		rconPassword: `live-${randomBytes(12).toString("hex")}`,
		serverDir: resolve(serverDir),
		suites,
	};
}
