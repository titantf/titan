#!/usr/bin/env bun
/**
 * The map capture rig (docs/game/MAPSHOT.md, SPEC section 3 of the map
 * database): real pictures of each map from the mapper's own cameras, plus a
 * top-down overview placed in world units for the heat layer.
 *
 *   TF2DS_DIR=E:/tf2ds-hype TF2_CLIENT_DIR="E:/SteamLibrary/steamapps/common/Team Fortress 2" \
 *     bun run game:mapshot --maps cp_badlands,pl_upward [--out DIR] [--port 27400] [--settle 2500]
 *
 * Builds titan-mapshot, installs it on the local dedicated server, starts
 * the server and the TF2 client (windowed), runs every map and hands each
 * result to the publisher (a folder here: <out>/maps/<map>/<bspCrc>/). Exit
 * code 1 when a map failed; its manifest says why.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";
import type { Rcon } from "../live/rcon";
import { parseErrorLog } from "../live/report";
import { fetchRuntime } from "../live/runtime";
import type { ServerProcess } from "../live/server";
import {
	readErrorLogs,
	startServer,
	stopServer,
	waitForRcon,
} from "../live/server";
import { captureMap } from "./capture";
import { RenderClient } from "./client";
import type { MapshotConfig } from "./config";
import { BUILD, loadConfig } from "./config";
import { parseClient } from "./protocol";
import type { CapturePublisher } from "./publish";
import { FolderPublisher } from "./publish";
import {
	assertServerFree,
	compilePlugin,
	installRenderServer,
} from "./render-server";

export interface MapResult {
	error: string | null;
	map: string;
	shots: number;
	status: "done" | "failed";
	stored: string | null;
	warnings: string[];
}

/** Runs the rig for every map of `cfg` and hands each result to `publisher`. */
export async function runCapture(
	cfg: MapshotConfig,
	publisher: CapturePublisher
): Promise<MapResult[]> {
	assertServerFree(cfg.serverDir);
	const runtime = await fetchRuntime(cfg.cacheDir);
	const smx = compilePlugin(runtime);
	installRenderServer(cfg, runtime, smx);

	const results: MapResult[] = [];
	const target = {
		map: cfg.maps[0] ?? "",
		port: cfg.port,
		rconPassword: cfg.rconPassword,
		serverDir: cfg.serverDir,
	};
	let srcds: ServerProcess | null = null;
	let server: Rcon | null = null;
	const client = new RenderClient(cfg);
	try {
		console.log(
			`mapshot: starting the render server on ${target.map} (port ${cfg.port})`
		);
		srcds = startServer(target);
		server = await waitForRcon(target, srcds);
		parseClient(await server.exec("sm_mapshot_client"));
		console.log("mapshot: titan-mapshot answers; starting the TF2 client");
		await client.start({ host: "127.0.0.1", port: cfg.port });
		for (const [i, map] of cfg.maps.entries()) {
			let run: Awaited<ReturnType<typeof captureMap>>;
			try {
				run = await captureMap({ cfg, client, server }, map, i === 0);
			} catch (error) {
				// No BSP, so no version to file a manifest under.
				const message = error instanceof Error ? error.message : String(error);
				results.push({
					error: message,
					map,
					shots: 0,
					status: "failed",
					stored: null,
					warnings: [],
				});
				console.log(`mapshot: ${map}: failed (${message})`);
				continue;
			}
			const { manifest } = run;
			let stored: string | null = null;
			try {
				stored = await publisher.publish(manifest, run.pictures);
			} catch (error) {
				manifest.status = "failed";
				manifest.error = `publishing failed: ${String(error)}`;
			}
			results.push({
				error: manifest.error,
				map,
				shots: manifest.shots.length,
				status: manifest.status,
				stored,
				warnings: manifest.warnings,
			});
			console.log(
				`mapshot: ${map}: ${manifest.status}, ${manifest.shots.length} shots${manifest.error ? ` (${manifest.error})` : ""}${stored ? ` -> ${stored}` : ""}`
			);
		}
	} finally {
		await client.stop();
		if (srcds) {
			await stopServer(srcds, server);
		}
	}
	for (const e of parseErrorLog(readErrorLogs(target))) {
		console.log(`mapshot: SourceMod error: ${e.split("\n")[0]}`);
	}
	return results;
}

async function main() {
	const cfg = loadConfig(process.argv.slice(2));
	console.log(`mapshot: ${cfg.maps.length} map(s) -> ${cfg.outDir}`);
	let results: MapResult[] = [];
	let fatal: string | null = null;
	try {
		results = await runCapture(cfg, new FolderPublisher(cfg.outDir));
	} catch (error) {
		fatal = error instanceof Error ? error.message : String(error);
		console.log(`mapshot: FAILED: ${fatal}`);
	}
	mkdirSync(BUILD, { recursive: true });
	const report = join(BUILD, "report.json");
	writeFileSync(
		report,
		`${JSON.stringify({ at: new Date().toISOString(), fatal, results }, null, 2)}\n`
	);
	const failed = results.filter((r) => r.status === "failed");
	console.log(
		`mapshot: ${results.length - failed.length} of ${cfg.maps.length} map(s) done; report ${report}`
	);
	// Let the console flush before the exit code.
	await sleep(100);
	process.exit(
		fatal || failed.length > 0 || results.length < cfg.maps.length ? 1 : 0
	);
}

if (import.meta.main) {
	await main();
}
