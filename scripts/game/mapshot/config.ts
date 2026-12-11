/**
 * Settings of a capture run (docs/game/MAPSHOT.md). Everything comes from
 * the command line or the environment; nothing points at a deployment.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { BUILD as LIVE_BUILD, ROOT } from "../live/config";
import { assertMapName } from "./manifest";

export const BUILD = join(ROOT, "build/game/mapshot");

export interface MapshotConfig {
	/** Runtime archive cache (shared with the live tests). */
	cacheDir: string;
	/** TF2 install of the render client (holds tf_win64.exe and tf/). */
	clientDir: string;
	/** Usercon (RCON) port of the render client. */
	clientPort: number;
	clientRconPassword: string;
	maps: string[];
	/** Folder publisher root: pictures land in <out>/maps/<map>/<bspCrc>/. */
	outDir: string;
	/** Game port (UDP) and RCON port (TCP) of the render server. */
	port: number;
	rconPassword: string;
	/** TF2 dedicated server install (holds srcds.exe and tf/). */
	serverDir: string;
	/** Wait after moving the client before the screenshot, in ms. */
	settleMs: number;
	window: { height: number; width: number };
}

function arg(argv: string[], name: string): string | undefined {
	const i = argv.indexOf(`--${name}`);
	return i === -1 ? undefined : argv[i + 1];
}

function int(
	value: string | undefined,
	fallback: number,
	name: string
): number {
	const n = Number(value ?? fallback);
	if (!Number.isInteger(n) || n <= 0) {
		throw new Error(`--${name} must be a positive whole number`);
	}
	return n;
}

export function loadConfig(argv: string[]): MapshotConfig {
	if (process.platform !== "win32") {
		throw new Error(
			"game:mapshot drives a Windows TF2 client and server; see docs/game/MAPSHOT.md"
		);
	}
	const serverDir = arg(argv, "server") ?? process.env.TF2DS_DIR ?? "";
	if (!(serverDir && existsSync(join(serverDir, "srcds.exe")))) {
		throw new Error(
			"Set TF2DS_DIR (or --server) to a TF2 dedicated server install that has srcds.exe."
		);
	}
	const clientDir = arg(argv, "client") ?? process.env.TF2_CLIENT_DIR ?? "";
	if (!(clientDir && existsSync(join(clientDir, "tf_win64.exe")))) {
		throw new Error(
			"Set TF2_CLIENT_DIR (or --client) to the TF2 game folder (steamapps/common/Team Fortress 2)."
		);
	}
	const maps = (arg(argv, "maps") ?? "")
		.split(",")
		.map((m) => m.trim())
		.filter(Boolean);
	if (maps.length === 0) {
		throw new Error("--maps is required, e.g. --maps cp_badlands,pl_upward");
	}
	for (const map of maps) {
		assertMapName(map);
	}
	const port = int(
		arg(argv, "port") ?? process.env.MAPSHOT_PORT,
		27_400,
		"port"
	);
	const width = int(arg(argv, "width"), 1920, "width");
	const height = int(arg(argv, "height"), 1080, "height");
	return {
		cacheDir: process.env.LIVE_CACHE_DIR ?? join(LIVE_BUILD, "cache"),
		clientDir: resolve(clientDir),
		clientPort: int(arg(argv, "client-port"), port + 15, "client-port"),
		clientRconPassword: `shot-${randomBytes(12).toString("hex")}`,
		maps,
		outDir: resolve(
			arg(argv, "out") ?? process.env.MAPSHOT_OUT ?? join(BUILD, "out")
		),
		port,
		rconPassword: `shot-${randomBytes(12).toString("hex")}`,
		serverDir: resolve(serverDir),
		settleMs: int(arg(argv, "settle"), 2500, "settle"),
		window: { height, width },
	};
}
